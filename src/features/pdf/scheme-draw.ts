/**
 * Draws mark schemes the way the real documents do: ruled Question | Answer | Marks | Guidance tables with a grey
 * header row that repeats, thin black rules, bold right-aligned marks. Two users:
 *  - drawMarkschemeDocument: the standalone mark scheme (front page, marking notes, the table, "page x of y" by the painter).
 *  - prepareTeacherScheme: the same rows, one table under each question of the teacher copy.
 * Rows come from ./scheme.ts; when a question has the board's own rows as vector artwork (./scheme-crop.ts) the frame,
 * the header and the question column are drawn here with this paper's numbering and the artwork sits next to them.
 */
import { PDFDocument, StandardFonts, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFEmbeddedPage, type PDFPage, type RGB } from "pdf-lib";
import type { AnswerLine } from "./answer";
import { buildSolutionLines } from "./solution";
import { A4, CONTENT, MARGIN, SPACING } from "./layout";
import { logoPlacement, type BrandPainter } from "./branding";
import { drawFlat, drawText, flatHeight, flattenParas, textWidth, type FlatLine, type Family, type FontSet, type Style } from "./rich-draw";
import { parseText, textParas, type Para } from "./rich";
import { ABBREVIATIONS, NOTES_TITLE, PRINCIPLES, buildSchemeBlock, schemeFamily, type SchemeBlock, type SchemeFamily, type SchemeRow } from "./scheme";
import { CROP_TEXT_SIZE, MIN_TEXT_PT, msCropAsset, readMsMeta, type MsMeta } from "./scheme-crop";
import { toWinAnsi, truncateToWidth, wrapText } from "./text";
import { isRemarked, marksLabel, totalMarks, type RenderData, type RenderItem } from "./types";

// ---------------------------------------------------------------------------------------------
// Constants

const INK = rgb(0, 0, 0);
const GREY = rgb(0.38, 0.38, 0.4);
const HEAD_FILL = rgb(0.9, 0.9, 0.91);
const NOTE_GREY = rgb(0.955, 0.955, 0.96);
/** PapaWiz pink: the one accent of the document. */
export const PAPAWIZ_PINK = rgb(1, 0.36, 0.78);
const PINK_TINT = rgb(1, 0.94, 0.98);

const RULE = 0.55;
const PADX = 4.5;
const PADY = 4.5;
const SIZE = 9;
const MIN_ROW = 19;
const HEAD_H = 22;
/** A safety valve for a pathological cell. */
const MAX_CELL_LINES = 600;

export async function embedSchemeFonts(doc: PDFDocument): Promise<FontSet> {
  return {
    sans: {
      r: await doc.embedFont(StandardFonts.Helvetica),
      b: await doc.embedFont(StandardFonts.HelveticaBold),
      i: await doc.embedFont(StandardFonts.HelveticaOblique),
      bi: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    },
    serif: {
      r: await doc.embedFont(StandardFonts.TimesRoman),
      b: await doc.embedFont(StandardFonts.TimesRomanBold),
      i: await doc.embedFont(StandardFonts.TimesRomanItalic),
      bi: await doc.embedFont(StandardFonts.TimesRomanBoldItalic),
    },
    symbol: await doc.embedFont(StandardFonts.Symbol),
  };
}

// ---------------------------------------------------------------------------------------------
// Geometry and units

type Geo = {
  kind: "rows3" | "rows4" | "crop";
  x: number;
  /** x of every vertical rule relative to the table's left edge, Question column first. */
  cols: number[];
  names: string[];
  fam: Family;
  /** Crop scale; 1 for text rows. */
  scale: number;
  /** Used to decide whether two questions can share one table. */
  sig: string;
};

const width = (g: Geo) => g.cols[g.cols.length - 1]!;

function rowsGeo(kind: "rows3" | "rows4", x: number, W: number, fam: Family, family: SchemeFamily): Geo {
  const q = Math.round(W * 0.102);
  const m = Math.round(W * 0.074);
  if (kind === "rows3") return { kind, x, cols: [0, q, W - m, W], names: ["Question", "Answer", "Marks"], fam, scale: 1, sig: `r3:${Math.round(W)}` };
  const rest = W - q - m;
  const answer = Math.round(rest * 0.47);
  return { kind, x, cols: [0, q, q + answer, q + answer + m, W], names: ["Question", "Answer", "Marks", family === "maths" ? "Partial Marks" : "Guidance"], fam, scale: 1, sig: `r4:${Math.round(W)}` };
}

/** Width of the question column beside a crop: wide enough to fill the page up to the real 64 pt. */
function cropQ(meta: MsMeta, scale: number, W: number): number {
  const base = meta.layout === "edexcel" ? 62 : 50;
  const tw = meta.cols[meta.cols.length - 1]! * scale;
  return Math.max(base, Math.min(66, W - tw));
}

function cropGeo(meta: MsMeta, scale: number, x: number, W: number): Geo {
  const q = cropQ(meta, scale, W);
  const cols = [0, ...meta.cols.map((c) => q + c * scale)];
  const first = meta.layout === "edexcel" ? "Question number" : "Question";
  return { kind: "crop", x, cols, names: [first, ...meta.headers], fam: meta.font === "serif" ? "serif" : "sans", scale, sig: `c:${meta.layout}:${meta.cols.map((c) => Math.round(c)).join(",")}:${scale.toFixed(3)}` };
}

type Draw = (page: PDFPage, top: number) => void;
export type Unit = {
  h: number;
  draw: Draw;
  /** Cut a unit at `avail`; null when it can't be cut there. */
  split?: (avail: number) => [Unit, Unit] | null;
  /** Set for a unit of several rows, which may be cut whenever it doesn't fit: the height of its first row. */
  least?: number;
};
export type Head = { h: number; draw: Draw };
export type Section = { geo: Geo; head: Head; units: Unit[]; landscape: boolean };

function hline(page: PDFPage, x0: number, x1: number, y: number, thickness = RULE) {
  page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness, color: INK });
}
function vline(page: PDFPage, x: number, y0: number, y1: number, thickness = RULE) {
  page.drawLine({ start: { x, y: y0 }, end: { x, y: y1 }, thickness, color: INK });
}

const st = (g: Geo, o: Partial<Style> = {}): Style => ({ family: g.fam, size: SIZE, ...o });

/** The header row: grey, bold, names centred in their columns. */
function makeHead(g: Geo, fonts: FontSet, h: number, size: number): Head {
  return {
    h,
    draw(page, top) {
      const w = width(g);
      page.drawRectangle({ x: g.x, y: top - h, width: w, height: h, color: HEAD_FILL });
      hline(page, g.x, g.x + w, top);
      hline(page, g.x, g.x + w, top - h);
      g.cols.forEach((c) => vline(page, g.x + c, top, top - h));
      g.names.forEach((name, i) => {
        const cell = g.cols[i + 1]! - g.cols[i]!;
        let s = size;
        const style = (sz: number): Style => ({ family: g.fam, size: sz, b: true });
        while (s > 6 && textWidth(name, style(s), fonts) > cell - 4) s -= 0.5;
        const tw = textWidth(name, style(s), fonts);
        drawText(page, name, g.x + g.cols[i]! + (cell - tw) / 2, top - h / 2 - s * 0.3, style(s), fonts);
      });
    },
  };
}

// ---- text rows

type RowSpec = {
  q: string;
  tag?: string;
  ans: FlatLine[];
  gui: FlatLine[];
  note: FlatLine[];
  tone?: "remark" | "ai";
  marks: string;
  /** Continuation of a row cut at a page break. */
  cont: boolean;
};

function cellWidths(g: Geo): { ans: number; gui: number; note: number } {
  const c = g.cols;
  const ans = c[2]! - c[1]! - PADX * 2;
  const gui = g.kind === "rows4" ? c[4]! - c[3]! - PADX * 2 : 0;
  return { ans, gui, note: c[c.length - 1]! - c[1]! - PADX * 2 };
}

function rowHeight(spec: RowSpec): number {
  const noteH = spec.note.length ? flatHeight(spec.note) + PADY * 2 : 0;
  const cells = Math.max(spec.ans.length ? flatHeight(spec.ans) : 0, spec.gui.length ? flatHeight(spec.gui) : 0) + PADY * 2;
  const label = spec.q ? 11 + (spec.tag ? 10 : 0) + PADY * 2 - 2 : 0;
  return Math.max(MIN_ROW, noteH, cells, label);
}

function takeLines(lines: readonly FlatLine[], avail: number): number {
  let used = 0;
  let n = 0;
  for (const l of lines) {
    const h = l.lead + l.gap;
    if (used + h > avail + 0.01 && n > 0) break;
    used += h;
    n++;
  }
  return n;
}

function rowUnit(spec: RowSpec, g: Geo, fonts: FontSet, accent: RGB): Unit {
  const h = rowHeight(spec);
  const isNote = spec.note.length > 0;
  const draw: Draw = (page, top) => {
    const w = width(g);
    const x0 = g.x;
    const bottom = top - h;
    const c = g.cols;
    if (isNote) {
      page.drawRectangle({ x: x0 + c[1]!, y: bottom, width: w - c[1]!, height: h, color: spec.tone === "remark" ? PINK_TINT : NOTE_GREY });
      if (spec.tone === "remark") page.drawRectangle({ x: x0 + c[1]!, y: bottom, width: 2.5, height: h, color: accent });
    }
    // rules: full-width top rule except over a question column that continues the row above
    hline(page, x0 + (spec.q || spec.cont ? 0 : c[1]!), x0 + w, top);
    vline(page, x0 + c[0]!, top, bottom);
    vline(page, x0 + c[1]!, top, bottom);
    vline(page, x0 + w, top, bottom);
    if (!isNote) for (let i = 2; i < c.length - 1; i++) vline(page, x0 + c[i]!, top, bottom);
    // question label, centred, with the small tag under it
    if (spec.q) {
      const s: Style = { family: g.fam, size: 9.5 };
      const cell = c[1]! - c[0]!;
      let size = 9.5;
      while (size > 6 && textWidth(spec.q, { ...s, size }, fonts) > cell - 3) size -= 0.5;
      const tw = textWidth(spec.q, { ...s, size }, fonts);
      drawText(page, spec.q, x0 + (cell - tw) / 2, top - PADY - 7.2, { ...s, size }, fonts);
      if (spec.tag) {
        const ts: Style = { family: "sans", size: 6, b: true, color: GREY };
        const tww = textWidth(spec.tag, ts, fonts);
        const bx = x0 + (cell - tww) / 2 - 2.5;
        page.drawRectangle({ x: bx, y: top - PADY - 19.5, width: tww + 5, height: 8, borderColor: GREY, borderWidth: 0.5 });
        drawText(page, spec.tag, bx + 2.5, top - PADY - 17.2, ts, fonts);
      }
    }
    if (isNote) {
      drawFlat(page, spec.note, x0 + c[1]! + PADX + (spec.tone === "remark" ? 3 : 0), top - PADY, st(g, { i: spec.tone === "ai", family: "sans" }), fonts);
      if (spec.marks) {
        const ms: Style = { family: g.fam, size: 11, b: true };
        const tw = textWidth(spec.marks, ms, fonts);
        drawText(page, spec.marks, x0 + w - PADX - 3 - tw, top - h / 2 - 3.6, ms, fonts);
      }
      return;
    }
    drawFlat(page, spec.ans, x0 + c[1]! + PADX, top - PADY, st(g), fonts);
    if (spec.marks) {
      const ms: Style = { family: g.fam, size: SIZE, b: true };
      const tw = textWidth(spec.marks, ms, fonts);
      drawText(page, spec.marks, x0 + c[3]! - PADX - tw, top - PADY - 7, ms, fonts);
    }
    if (g.kind === "rows4") drawFlat(page, spec.gui, x0 + c[3]! + PADX, top - PADY, st(g), fonts);
  };
  const split = (avail: number): [Unit, Unit] | null => {
    if (isNote || avail < MIN_ROW + 4) return null;
    const room = avail - PADY * 2;
    const na = takeLines(spec.ans, room);
    const ng = takeLines(spec.gui, room);
    if (na >= spec.ans.length && ng >= spec.gui.length) return null;
    if (na === 0 && ng === 0) return null;
    const first: RowSpec = { ...spec, ans: spec.ans.slice(0, na), gui: spec.gui.slice(0, ng) };
    const rest: RowSpec = { ...spec, q: "", tag: undefined, ans: spec.ans.slice(na), gui: spec.gui.slice(ng), marks: "", cont: true };
    return [rowUnit(first, g, fonts, accent), rowUnit(rest, g, fonts, accent)];
  };
  return { h, draw, split };
}

/** Cells of one scheme row, set to the table's column widths. */
export function measureRow(row: SchemeRow, g: Geo, fonts: FontSet, accent: RGB): Unit {
  const w = cellWidths(g);
  const style = st(g);
  const bold = (ps: Para[]) => ps;
  const flat = (ps: Para[], width: number, s: Style): FlatLine[] => flattenParas(bold(ps), s, width, fonts, { leading: SIZE * 1.22, gap: 3 }).slice(0, MAX_CELL_LINES);
  const spec: RowSpec = {
    q: row.q,
    tag: row.tag,
    ans: row.note ? [] : flat(row.answer, w.ans, style),
    gui: row.note || g.kind !== "rows4" ? [] : flat(row.guidance, w.gui, style),
    note: row.note ? flat(row.note, w.note - (row.marks ? 30 : 0), { ...style, family: "sans" }) : [],
    tone: row.tone,
    marks: row.marks,
    cont: false,
  };
  return rowUnit(spec, g, fonts, accent);
}

// ---- crop units

type CropArt = { pages: PDFEmbeddedPage[]; meta: MsMeta };

/** The picture of one segment next to our own question column, aligned with the picture's rules. */
function cropUnit(art: CropArt, seg: number, label: (raw: string, first: boolean) => string, g: Geo, fonts: FontSet, from = 0, to?: number): Unit {
  const s = art.meta.segments[seg]!;
  const page0 = art.pages[seg]!;
  const sc = g.scale;
  const q = g.cols[1]!;
  const end = to ?? s.rows.length;
  // The part of the picture from row `from` up to row `end`.
  const y0 = from > 0 ? s.rows[from]!.y0 : 0;
  const y1 = end < s.rows.length ? s.rows[end]!.y0 : s.h;
  const h = (y1 - y0) * sc;
  const whole = from === 0 && end === s.rows.length;
  // Only the top of a labelled row is a sure rule across the whole table: the rows under (a) stay with (a).
  const cuts: number[] = [];
  for (let i = from + 1; i < end; i++) if (s.rows[i]!.label && s.rows[i]!.y0 > y0 + 8 && s.rows[i]!.y0 < y1 - 8) cuts.push(i);
  return {
    h,
    least: cuts.length ? (s.rows[cuts[0]!]!.y0 - y0) * sc : h,
    split(avail) {
      const at = cuts.filter((i) => (s.rows[i]!.y0 - y0) * sc <= avail + 0.01).pop();
      return at === undefined ? null : [cropUnit(art, seg, label, g, fonts, from, at), cropUnit(art, seg, label, g, fonts, at, end)];
    },
    draw(page, top) {
      const x0 = g.x;
      const w = width(g);
      if (!whole) page.pushOperators(pushGraphicsState(), rectangle(x0 + q - 2, top - h, s.w * sc + 4, h), clip(), endPath());
      page.drawPage(page0, { x: x0 + q, y: top + y0 * sc - s.h * sc, width: s.w * sc, height: s.h * sc });
      if (!whole) page.pushOperators(popGraphicsState());
      hline(page, x0, x0 + q, top);
      hline(page, x0 + q, x0 + w, top, RULE * Math.max(0.6, sc));
      vline(page, x0, top, top - h);
      // the picture carries its own left and right rules: drawing them again would make them look double
      // our question labels, on the crop's own row tops
      s.rows.slice(from, end).forEach((r, k) => {
        const i = from + k;
        const y = top - (r.y0 - y0) * sc;
        const text = label(r.label, seg === 0 && i === 0);
        if (k > 0 && text) hline(page, x0, x0 + q, y);
        if (!text) return;
        const style: Style = { family: g.fam, size: 9.5 };
        const tw = textWidth(text, style, fonts);
        drawText(page, text, x0 + Math.max(2, (q - tw) / 2), y - PADY - 7.2, style, fonts);
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// From items to sections

export type SchemeEnv = {
  doc: PDFDocument;
  fonts: FontSet;
  accent: RGB;
  family: SchemeFamily;
  /** Page content area: x, width, and the landscape width. */
  x: number;
  W: number;
  Wland: number;
  /** Allow landscape pages (standalone document only). */
  landscape: boolean;
  /** Lowest text size (pt) accepted for a scaled crop on a portrait page. */
  minText: number;
  /** Header row height and text size. */
  headH: number;
  headSize: number;
};

async function embedArt(doc: PDFDocument, item: RenderItem, bytes: Uint8Array | null): Promise<CropArt | null> {
  if (!bytes) return null;
  const meta = readMsMeta(msCropAsset(item)?.meta);
  if (!meta) return null;
  try {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const idx = src.getPageIndices();
    if (idx.length < meta.segments.length) return null;
    // Use the page's own box: a crop cut out of a bigger page keeps its original coordinates.
    const use = idx.slice(0, meta.segments.length).map((i) => src.getPage(i));
    const boxes = use.map((p) => {
      const b = p.getCropBox() ?? p.getMediaBox();
      return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height };
    });
    const pages = await doc.embedPages(use, boxes);
    return { pages, meta };
  } catch {
    return null;
  }
}

type Plan = { block: SchemeBlock; art: CropArt | null; geo: Geo; landscape: boolean };

/** Table height below the header row on a landscape and on a portrait page. */
const LAND_ROOM = A4.width - 40 - 40 - 2 - HEAD_H - 4;
const PORT_ROOM = CONTENT.height - 2 - HEAD_H - 4;

/** Height of the tallest piece of a crop that has to stay in one piece (see the cuts of cropUnit). */
function tallestPiece(meta: MsMeta): number {
  return Math.max(
    ...meta.segments.map((s) => {
      const tops = [0, ...s.rows.filter((r, i) => i > 0 && r.label).map((r) => r.y0), s.h].sort((p, q) => p - q);
      return Math.max(...tops.slice(1).map((y, i) => y - tops[i]!));
    }),
  );
}

/**
 * `wide`: this document has landscape pages anyway. Rows set from text then go on them too, and so does a picture that
 * would have to shrink to fit a portrait page. Tables that were portrait in the real document stay portrait.
 */
function planFor(env: SchemeEnv, block: SchemeBlock, art: CropArt | null, wide = false): Plan {
  const fam: Family = env.family === "maths" ? "serif" : "sans";
  if (art) {
    const q = art.meta.layout === "edexcel" ? 62 : 50;
    const tw = art.meta.cols[art.meta.cols.length - 1]!;
    const size = CROP_TEXT_SIZE[art.meta.layout];
    const tallest = tallestPiece(art.meta);
    const sP = Math.min(1, (env.W - q) / tw, PORT_ROOM / tallest);
    if (sP * size >= env.minText && !(wide && sP < 0.95 && tallest * sP < LAND_ROOM)) return { block, art, geo: cropGeo(art.meta, sP, env.x, env.W), landscape: false };
    if (env.landscape) {
      // Slightly enlarged when that fills the page.
      const sL = Math.min(1.12, LAND_ROOM / tallest, (env.Wland - q) / tw);
      if (sL * size >= 6) return { block, art, geo: cropGeo(art.meta, sL, env.x, env.Wland), landscape: true };
    } else if (sP * size >= 6.2) {
      return { block, art, geo: cropGeo(art.meta, sP, env.x, env.W), landscape: false };
    }
    // too wide to read: the stored text rows are used instead
  }
  return { block, art: null, geo: rowsGeo(block.mcq ? "rows3" : "rows4", env.x, wide ? env.Wland : env.W, fam, env.family), landscape: wide };
}

/** Cut a tall unit into pieces of at most `h` points (they flow over pages like separate rows). */
function fragments(u: Unit, h: number): Unit[] {
  if (u.h <= h || !u.split) return [u];
  const parts = u.split(h);
  return parts ? [parts[0], ...fragments(parts[1], h)] : [u];
}

function unitsOf(env: SchemeEnv, plan: Plan, fragH?: number): Unit[] {
  const { block, art, geo } = plan;
  const units: Unit[] = [];
  const rest = art ? block.rows.filter((r) => r.note) : block.rows;
  if (art) {
    const labelOf = (raw: string, first: boolean): string => (raw ? `${block.number}${raw}` : first ? String(block.number) : "");
    art.meta.segments.forEach((_, i) => {
      const u = cropUnit(art, i, labelOf, geo, env.fonts);
      units.push(...(fragH ? fragments(u, fragH) : [u]));
    });
  }
  for (const r of rest) {
    const u = measureRow(r, geo, env.fonts, env.accent);
    units.push(...(fragH ? fragments(u, fragH) : [u]));
  }
  return units;
}

/** Sections of consecutive questions that can share one table (same columns, same scale, same page shape). */
async function buildSections(env: SchemeEnv, data: RenderData, crops: ReadonlyArray<Uint8Array | null>): Promise<Section[]> {
  const arts = await Promise.all(data.items.map((item, i) => (item.ai ? Promise.resolve(null) : embedArt(env.doc, item, crops[i] ?? null))));
  const sections: Section[] = [];
  let plans = data.items.map((item, i) => planFor(env, buildSchemeBlock(item, i + 1), arts[i] ?? null));
  // Turning the pages back and forth leaves half-empty ones: rows set from text take the shape of the table before them.
  if (plans.some((p) => p.landscape)) {
    plans = plans.map((p, i) => (arts[i] ? planFor(env, p.block, arts[i]!, true) : p));
    let land = plans.find((p) => p.art)?.landscape ?? false;
    plans = plans.map((p) => {
      if (p.art) land = p.landscape;
      return p.art ? p : planFor(env, p.block, null, land);
    });
  }
  plans.forEach((plan) => {
    const units = unitsOf(env, plan);
    const last = sections[sections.length - 1];
    if (last && last.geo.sig === plan.geo.sig && last.landscape === plan.landscape) last.units.push(...units);
    else sections.push({ geo: plan.geo, head: makeHead(plan.geo, env.fonts, env.headH, env.headSize), units, landscape: plan.landscape });
  });
  return sections;
}

// ---------------------------------------------------------------------------------------------
// Standalone document

type PageInfo = { bare?: boolean };

function wordmark(page: PDFPage, fonts: FontSet, x: number, y: number, size: number) {
  drawText(page, "papawiz", x, y, { family: "sans", size, b: true }, fonts);
}

export async function drawMarkschemeDocument(args: {
  doc: PDFDocument;
  data: RenderData;
  fonts: FontSet;
  brand: BrandPainter;
  pageInfo: PageInfo[];
  crops: ReadonlyArray<Uint8Array | null>;
  institution: string | null;
  platform: boolean;
}): Promise<void> {
  const { doc, data, fonts, brand, pageInfo } = args;
  const family = schemeFamily(data.syllabus?.subject);
  const accent = brand.custom ? brand.accent : PAPAWIZ_PINK;
  const env: SchemeEnv = {
    doc,
    fonts,
    accent,
    family,
    x: CONTENT.left,
    W: CONTENT.width,
    Wland: A4.height - MARGIN.left - MARGIN.right,
    landscape: true,
    minText: MIN_TEXT_PT,
    headH: HEAD_H,
    headSize: 9,
  };
  const sections = await buildSections(env, data, args.crops);

  // The front page is page one: add it now, draw it once the page count is known.
  const front = doc.addPage([A4.width, A4.height]);
  pageInfo.push({ bare: true });

  drawNotes(doc, data, fonts, family, accent, pageInfo);

  // ---- the table
  let page: PDFPage | null = null;
  let y = 0;
  let pageW: number = A4.width;
  let pageBottom: number = CONTENT.bottom;
  let current: Section | null = null;
  let landscape = false;
  /** Nothing but the header row is on the page yet. */
  let atTop = false;
  const startPage = (land: boolean, section: Section) => {
    if (page && current) hline(page, current.geo.x, current.geo.x + width(current.geo), y);
    landscape = land;
    page = land ? doc.addPage([A4.height, A4.width]) : doc.addPage([A4.width, A4.height]);
    pageW = land ? A4.height : A4.width;
    pageBottom = land ? 40 : CONTENT.bottom;
    pageInfo.push(land ? { bare: true } : {});
    y = (land ? A4.width - 40 : CONTENT.top) - 2;
    if (land) {
      const title = truncateToWidth(toWinAnsi(data.paper.title || "Untitled paper"), pageW - MARGIN.left - MARGIN.right - 90, (s) => fonts.sans.r.widthOfTextAtSize(s, 8));
      drawText(page, title, MARGIN.left, A4.width - 26, { family: "sans", size: 8, color: INK }, fonts);
      const lab = "Mark scheme";
      drawText(page, lab, pageW - MARGIN.right - textWidth(lab, { family: "sans", size: 8, b: true }, fonts), A4.width - 26, { family: "sans", size: 8, b: true }, fonts);
      hline(page, MARGIN.left, pageW - MARGIN.right, A4.width - 31, 0.5);
    }
    section.head.draw(page, y);
    y -= section.head.h;
    current = section;
    atTop = true;
  };

  for (const section of sections) {
    const first = section.units[0];
    if (!first) continue;
    const sameShape = page !== null && landscape === section.landscape;
    // a new table starts on this page if its header and first row fit; otherwise on the next page
    const fresh = (section.landscape ? A4.width - 40 : CONTENT.top) - 2 - (section.landscape ? 40 : CONTENT.bottom) - section.head.h;
    const need = first.least ?? (first.h <= fresh ? first.h : 80);
    if (!sameShape || y - (section.head.h + 14 + need) < pageBottom) startPage(section.landscape, section);
    else {
      if (page && current) hline(page, current.geo.x, current.geo.x + width(current.geo), y);
      y -= 14;
      section.head.draw(page!, y);
      y -= section.head.h;
      current = section;
    }
    const pageRoom = (landscape ? A4.width - 40 : CONTENT.top) - pageBottom - section.head.h - 4;
    const queue = [...section.units];
    while (queue.length) {
      const u = queue.shift()!;
      if (u.h <= y - pageBottom + 0.01) {
        u.draw(page!, y);
        y -= u.h;
        atTop = false;
        continue;
      }
      if (u.least !== undefined) {
        const parts = u.split?.(y - pageBottom);
        if (parts) {
          parts[0].draw(page!, y);
          y -= parts[0].h;
          startPage(section.landscape, section);
          queue.unshift(parts[1]);
          continue;
        }
      }
      if (u.h <= pageRoom && !atTop) {
        startPage(section.landscape, section);
        queue.unshift(u);
        continue;
      }
      // taller than a page: cut it
      const parts = u.split?.(y - pageBottom);
      if (parts) {
        parts[0].draw(page!, y);
        y -= parts[0].h;
        startPage(section.landscape, section);
        queue.unshift(parts[1]);
        continue;
      }
      if (!atTop) startPage(section.landscape, section);
      const again = u.split?.(pageRoom);
      if (again) queue.unshift(...again);
      else {
        u.draw(page!, y);
        y -= u.h;
        atTop = false;
      }
    }
  }
  if (page && current) hline(page, (current as Section).geo.x, (current as Section).geo.x + width((current as Section).geo), y);

  drawFront(front, data, fonts, brand, accent, doc.getPageCount(), args.institution, args.platform);
}

// ---- front page

function drawFront(page: PDFPage, data: RenderData, f: FontSet, brand: BrandPainter, accent: RGB, pages: number, institution: string | null, platform: boolean) {
  const left = CONTENT.left;
  const right = CONTENT.right;
  const w = right - left;
  const s = data.syllabus;
  let y = A4.height - 56;

  // Wordmark (or the owner's logo / institution) at the top centre, like the logo on the real front page.
  if (brand.custom && brand.logo) {
    const box = logoPlacement(brand.logo, { left, right }, 1);
    page.drawImage(brand.logo.image, { x: box.x, y: y - box.h + 8, width: box.w, height: box.h });
    y -= box.h;
  } else if (brand.custom && institution) {
    const label = truncateToWidth(toWinAnsi(institution), w * 0.8, (t) => brand.titleFont.widthOfTextAtSize(t, 17));
    page.drawText(label, { x: left + (w - brand.titleFont.widthOfTextAtSize(label, 17)) / 2, y: y - 6, size: 17, font: brand.titleFont, color: INK });
  } else if (platform) {
    const tw = textWidth("papawiz", { family: "sans", size: 22, b: true }, f);
    wordmark(page, f, left + (w - tw) / 2, y - 6, 22);
  }

  // Heading and title block
  y = A4.height - 134;
  // always says practice, so nobody mistakes it for an official document
  const heading = s ? `${s.qualification} practice paper` : "Practice paper";
  drawText(page, heading, left, y, { family: "sans", size: 18, b: true }, f);
  y -= 30;
  // the one accent rule of the document
  page.drawRectangle({ x: left, y: y - 1.2, width: w, height: 2.4, color: accent });
  y -= 15;
  const subject = (s?.subject ?? "Mark scheme").toUpperCase();
  drawText(page, subject, left, y, { family: "sans", size: 9, b: true }, f);
  if (s) {
    const code = s.code;
    drawText(page, code, right - textWidth(code, { family: "sans", size: 9, b: true }, f), y, { family: "sans", size: 9, b: true }, f);
  }
  y -= 16;
  const title = truncateToWidth(toWinAnsi(data.paper.title || "Untitled paper"), w * 0.7, (t) => f.sans.r.widthOfTextAtSize(t, 8.5));
  drawText(page, title, left, y, { family: "sans", size: 8.5 }, f);
  const kind = data.paper.kind === "worksheet" ? "Practice worksheet" : "Practice paper";
  drawText(page, kind, right - textWidth(kind, { family: "sans", size: 8.5, b: true }, f), y, { family: "sans", size: 8.5, b: true }, f);
  y -= 15;
  drawText(page, "MARK SCHEME", left, y, { family: "sans", size: 8.5 }, f);
  y -= 15;
  drawText(page, `Maximum Mark: ${totalMarks(data)}`, left, y, { family: "sans", size: 8.5 }, f);
  y -= 13;
  hline(page, left, right, y, 0.9);

  // The box where the real page prints its status
  y -= 54;
  const bw = 250;
  page.drawRectangle({ x: left + (w - bw) / 2, y: y - 18, width: bw, height: 36, borderColor: INK, borderWidth: 0.9 });
  const label = "Practice paper, not an official exam document";
  const lw = textWidth(label, { family: "sans", size: 8, b: true }, f);
  drawText(page, label, left + (w - lw) / 2, y - 3, { family: "sans", size: 8, b: true }, f);
  y -= 48;

  // A short plain note
  const body: string[] = [
    "This mark scheme belongs to a practice paper made with PapaWiz. It is not an official exam document and it was not issued by an exam board.",
    "It shows the answer and the marks for each question, taken from the past-paper mark scheme where there is one. If a student gives a different answer that is also correct, the teacher decides whether to give the marks.",
    "Use it together with the question paper. Marks are whole numbers.",
  ];
  if (data.items.some((i) => isRemarked(i))) body.push("Some questions were re-marked by the teacher. The board's rows are kept and the new mark is shown on the line after them.");
  if (data.items.some((i) => i.ai)) body.push("Questions tagged AI-made have a mark scheme written by AI. AI can be wrong, so check these before you use them.");
  for (const para of body) {
    for (const line of wrapText(toWinAnsi(para), w, (t) => f.sans.r.widthOfTextAtSize(t, 8.5))) {
      drawText(page, line, left, y, { family: "sans", size: 8.5 }, f);
      y -= 11.5;
    }
    y -= 8;
  }

  // Foot: rule and page count, like "This document consists of N printed pages"
  const foot = 96;
  hline(page, left, right, foot, 0.9);
  const msg = `This document consists of ${pages} printed page${pages === 1 ? "" : "s"}.`;
  drawText(page, msg, left + (w - textWidth(msg, { family: "sans", size: 8.5 }, f)) / 2, foot - 16, { family: "sans", size: 8.5 }, f);
}

// ---- marking notes page(s)

function drawNotes(doc: PDFDocument, data: RenderData, f: FontSet, family: SchemeFamily, accent: RGB, pageInfo: PageInfo[]) {
  const x = CONTENT.left;
  const W = CONTENT.width;
  let page: PDFPage = doc.addPage([A4.width, A4.height]);
  pageInfo.push({});
  let y = CONTENT.top - 4;
  const fam: Family = "sans";
  const newPage = () => {
    page = doc.addPage([A4.width, A4.height]);
    pageInfo.push({});
    y = CONTENT.top - 4;
  };
  const centred = (text: string, size: number) => {
    const tw = textWidth(text, { family: fam, size, b: true }, f);
    drawText(page, text, x + (W - tw) / 2, y - size, { family: fam, size, b: true }, f);
    y -= size + 12;
  };

  centred(NOTES_TITLE[family], 10.5);
  const intro = "These rules apply to every question. Read them before you mark.";
  for (const line of wrapText(intro, W, (t) => f.sans.r.widthOfTextAtSize(t, 9))) {
    drawText(page, line, x, y - 9, { family: fam, size: 9 }, f);
    y -= 12;
  }
  y -= 6;

  // Principles: one box, rules between rows, never split a row over a page
  const style: Style = { family: fam, size: 9 };
  const rows = PRINCIPLES[family].map((p) => {
    const paras: Para[] = [{ runs: parseText(p.title.toUpperCase().replace("PRINCIPLE", "MARKING PRINCIPLE") + ":", { b: false }) }, ...p.body.map((b) => ({ runs: parseText(b) })), ...(p.bullets ?? []).map((b) => ({ runs: parseText(b), bullet: true }))];
    const lines = flattenParas(paras, style, W - PADX * 2 - 4, f, { leading: 11.4, gap: 5 });
    return { lines, h: flatHeight(lines) + PADY * 2 + 3 };
  });
  let first = true;
  for (const r of rows) {
    if (y - r.h < CONTENT.bottom) {
      hline(page, x, x + W, y);
      newPage();
      first = true;
    }
    if (first) hline(page, x, x + W, y);
    first = false;
    vline(page, x, y, y - r.h);
    vline(page, x + W, y, y - r.h);
    drawFlat(page, r.lines, x + PADX + 2, y - PADY - 1, style, f);
    y -= r.h;
    hline(page, x, x + W, y);
  }
  y -= 22;

  // Abbreviations
  const ab = ABBREVIATIONS[family];
  const aw = Math.round(W * 0.2);
  const abRows = ab.map(([k, v]) => {
    const lines = flattenParas([{ runs: parseText(v) }], style, W - aw - PADX * 2, f, { leading: 11.4 });
    return { k, lines, h: Math.max(18, flatHeight(lines) + PADY * 2) };
  });
  const need = 18 + (abRows[0]?.h ?? 18) * 2 + 20;
  if (y - need < CONTENT.bottom) newPage();
  drawText(page, "Shorthand used in this mark scheme", x, y - 9, { family: fam, size: 9.5, b: true }, f);
  y -= 22;
  const head = (): void => {
    page.drawRectangle({ x, y: y - 18, width: W, height: 18, color: HEAD_FILL });
    hline(page, x, x + W, y);
    hline(page, x, x + W, y - 18);
    [0, aw, W].forEach((c) => vline(page, x + c, y, y - 18));
    drawText(page, "Shorthand", x + PADX, y - 12.5, { family: fam, size: 9, b: true }, f);
    drawText(page, "What it means", x + aw + PADX, y - 12.5, { family: fam, size: 9, b: true }, f);
    y -= 18;
  };
  head();
  for (const r of abRows) {
    if (y - r.h < CONTENT.bottom) {
      hline(page, x, x + W, y);
      newPage();
      head();
    }
    [0, aw, W].forEach((c) => vline(page, x + c, y, y - r.h));
    drawText(page, r.k, x + PADX, y - PADY - 7, { family: fam, size: 9, b: true }, f);
    drawFlat(page, r.lines, x + aw + PADX, y - PADY, style, f);
    y -= r.h;
    hline(page, x, x + W, y);
  }
  void accent;
  void data;
}

// ---------------------------------------------------------------------------------------------
// Teacher copy: one table under each question

export type TeacherScheme = {
  /** Flow rows per item: the table's header and rows (as invisible placeholders with their heights), then the worked solution. */
  lines: AnswerLine[][];
  /** Draw the tables into the pages the layout placed the rows on. */
  draw(pages: PDFPage[], rows: ReadonlyArray<{ question: number; row: number; page: number; y: number; height: number }>, flow: ReadonlyArray<readonly AnswerLine[]>): void;
};

/** Tall rows of the teacher copy flow over pages in pieces of this height. */
const MAX_TEACHER_FRAG = 330;

export async function prepareTeacherScheme(args: {
  doc: PDFDocument;
  data: RenderData;
  fonts: FontSet;
  crops: ReadonlyArray<Uint8Array | null>;
  brand: BrandPainter;
  /** Measure for the worked-solution lines (same as answer.ts). */
  measure: (font: "regular" | "bold" | "italic", size: number, text: string) => number;
}): Promise<TeacherScheme> {
  const { doc, data, fonts, brand } = args;
  const family = schemeFamily(data.syllabus?.subject);
  const accent = brand.custom ? brand.accent : PAPAWIZ_PINK;
  const env: SchemeEnv = { doc, fonts, accent, family, x: CONTENT.left, W: CONTENT.width, Wland: CONTENT.width, landscape: false, minText: 6.5, headH: SPACING.continued, headSize: 8 };

  const arts = await Promise.all(data.items.map((item, i) => (item.ai ? Promise.resolve(null) : embedArt(doc, item, args.crops[i] ?? null))));
  const per = data.items.map((item, i) => {
    const plan = planFor(env, buildSchemeBlock(item, i + 1), arts[i] ?? null);
    return { head: makeHead(plan.geo, fonts, env.headH, env.headSize), units: unitsOf(env, plan, MAX_TEACHER_FRAG), geo: plan.geo };
  });

  const lines: AnswerLine[][] = per.map((p, i) => {
    const out: AnswerLine[] = [];
    const place = (h: number, unit: number, keepNext: boolean) => out.push({ text: "", font: "regular", size: 1, leading: h, indent: 0, spacer: true, keepNext, scheme: { unit } });
    place(p.head.h, -1, true);
    p.units.forEach((u, k) => place(u.h, k, k === 0 && p.units.length > 1 && p.units[0]!.h < 60));
    const item = data.items[i]!;
    const ws = item.ai ? (item.ai as { worked_solution?: unknown }).worked_solution : item.solution;
    if (ws) {
      const sol = buildSolutionLines({ ...item, solution: ws as RenderItem["solution"], ...(item.ai ? { question_number: null } : {}) }, { width: CONTENT.width - 20 }, args.measure);
      out.push(...sol);
    }
    if (out.length > 0) out[out.length - 1]!.keepNext = false;
    return out;
  });

  return {
    lines,
    draw(pages, rows, flow) {
      const lastY = new Map<string, { page: PDFPage; y: number; geo: Geo }>();
      rows.forEach((r, i) => {
        const p = per[r.question]!;
        const page = pages[r.page]!;
        const top = r.y + r.height;
        let unit = -2;
        if (r.row >= 0) unit = flow[r.question]![r.row]?.scheme?.unit ?? -2;
        else {
          // the "continued" row of a table repeats the header
          for (let j = i + 1; j < rows.length && rows[j]!.question === r.question; j++) {
            const u = rows[j]!.row >= 0 ? flow[r.question]![rows[j]!.row]?.scheme?.unit : undefined;
            if (u !== undefined) unit = -1;
            if (rows[j]!.row >= 0) break;
          }
        }
        if (unit === -1) p.head.draw(page, top);
        else if (unit >= 0) p.units[unit]!.draw(page, top);
        else return;
        lastY.set(`${r.question}:${r.page}`, { page, y: r.y, geo: p.geo });
      });
      for (const { page, y, geo } of lastY.values()) hline(page, geo.x, geo.x + width(geo), y);
    },
  };
}

export { marksLabel };
