/**
 * Builds the paper PDFs with pdf-lib. Three copies:
 *  - student: cover (exams) or compact header (worksheets), then the question crops.
 *  - teacher: the same, with each question followed by its answer / mark scheme block, then an
 *    answer grid and the sources.
 *  - markscheme: a standalone mark scheme for handing out.
 * Layout maths live in ./layout.ts, the answer text in ./answer.ts.
 */
import { LineCapStyle, PDFDocument, StandardFonts, rgb, type PDFEmbeddedPage, type PDFFont, type PDFPage } from "pdf-lib";
import { instructionLines, sourceLong, typeLabel } from "@/features/papers/format";
import { A4, CONTENT, DEFAULT_NUMBER_X, MARGIN, SPACING, formatDuration, gridCells, gridRows, layoutQuestions, type QuestionBox } from "./layout";
import { drawCover, isMcqPaper, layoutFor, usesSerif } from "./cover";
import { END_ROW, drawBlankPage, drawEnd, drawFrame, needsBlankPage } from "./frame";
import { buildAnswerLines, type AnswerFont, type AnswerLine } from "./answer";
import { aiMcqKey, aiSourceLine, buildAiAnswerLines, buildAiQuestionLines, type QLine } from "./ai-item";
import { buildSolutionLines } from "./solution";
import { createBrandPainter, logoPlacement, type BrandPainter, type PdfBranding } from "./branding";
import { toWinAnsi, truncateToWidth, wrapText } from "./text";
import { cropAsset, isRemarked, marksLabel, paperKind, totalMarks, type PdfCopy, type RenderData, type RenderItem } from "./types";

export type RenderOptions = {
  /** Free plan: diagonal watermark and "made free with" footer. */
  watermark: boolean;
  /** Premium branding: printed on the cover and in the header. */
  institution: string | null;
  /** Which document to build. Default: student (or teacher when the legacy `teacher` flag is set). */
  copy?: PdfCopy;
  /** @deprecated use `copy: "teacher"`. */
  teacher?: boolean;
  /** Crop PDF bytes per item (same order as `data.items`); null when it couldn't be fetched. */
  crops: Array<Uint8Array | null>;
  siteHost?: string;
  /** Premium branding (template settings, logo and watermark pictures). Absent: the plain paper. */
  branding?: PdfBranding | null;
};

const INK = rgb(0, 0, 0);
const GREY = rgb(0.38, 0.38, 0.4);
const LIGHT = rgb(0.75, 0.75, 0.77);
const PLACEHOLDER = { width: 420, height: 64 };
const TINT = rgb(0.955, 0.96, 0.97);
const ACCENT = rgb(0.16, 0.18, 0.24);
// The AI worked solution gets its own warm tint, orange bar and dashed edge so it can't pass for the board's scheme.
const SOLUTION_TINT = rgb(1, 0.965, 0.89);
const SOLUTION_EDGE = rgb(0.86, 0.55, 0.1);

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; number: PDFFont };
/** Fonts of the question text: Times for maths, Helvetica for everything else. */
type BodyFonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont };
/** Pages that draw their own header (cover, worksheet / mark scheme first page) skip the running one. */
type PageInfo = { bare?: boolean; cover?: boolean; blank?: boolean };

type Segment = { embedded: PDFEmbeddedPage | null; width: number; height: number; x: number | null };

async function embedCrop(doc: PDFDocument, item: RenderItem, bytes: Uint8Array | null): Promise<Segment[] | null> {
  if (!bytes) return null;
  try {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const indices = src.getPageIndices();
    if (indices.length === 0) return null;
    const pages = await doc.embedPdf(src, indices);
    const meta = cropAsset(item)?.meta;
    return pages.map((p, i) => {
      const x0 = meta?.segments?.[i]?.bbox?.[0];
      return { embedded: p, width: p.width, height: p.height, x: typeof x0 === "number" ? x0 : null };
    });
  } catch {
    return null;
  }
}

function text(page: PDFPage, s: string, x: number, y: number, size: number, font: PDFFont, color = INK) {
  const safe = toWinAnsi(s);
  if (safe) page.drawText(safe, { x, y, size, font, color });
}

function width(font: PDFFont, s: string, size: number) {
  return font.widthOfTextAtSize(toWinAnsi(s), size);
}

function fontOf(f: BodyFonts, name: AnswerFont): PDFFont {
  return name === "bold" ? f.bold : name === "italic" ? f.italic : f.regular;
}

/** Wrapped answer lines of every item, for the width of the answer block (or full width for the mark scheme). */
function answerLinesFor(data: RenderData, f: Fonts, mode: "teacher" | "markscheme", textWidth: number): AnswerLine[][] {
  const measure = (font: AnswerFont, size: number, t: string) => fontOf(f, font).widthOfTextAtSize(t, size);
  return data.items.map((item, i) => {
    if (item.ai) return buildAiAnswerLines(item, { number: i + 1, mode, width: textWidth }, measure); // AI-made: see ai-item.ts
    const lines = buildAnswerLines(item, { number: i + 1, mode, width: textWidth }, measure);
    // Only the teacher copy carries the AI worked solution, straight after the mark scheme block.
    return mode === "teacher" ? [...lines, ...buildSolutionLines(item, { width: textWidth }, measure)] : lines;
  });
}

const rowsOf = (lines: AnswerLine[]) => lines.map((l) => ({ height: l.leading, keepNext: l.keepNext }));

/** Baseline that centres a line of `size` in a row of `height`. */
const baselineIn = (rowBottom: number, height: number, size: number) => rowBottom + (height - size) / 2 + size * 0.2;

/** Custom instructions only: the default exam instructions don't belong on a worksheet. */
function worksheetNotes(instructions: unknown): string {
  const lines = Array.isArray(instructions)
    ? instructions
    : instructions && typeof instructions === "object" && Array.isArray((instructions as { lines?: unknown }).lines)
      ? (instructions as { lines: unknown[] }).lines
      : [];
  return lines
    .filter((l): l is string => typeof l === "string" && l.trim().length > 0)
    .map((l) => l.trim())
    .slice(0, 20)
    .join(" ");
}

type HeaderPlan = { bottom: number; draw: (page: PDFPage) => void };

/** Compact worksheet header: title, name / date / score line, optional notes. */
function planWorksheetHeader(data: RenderData, f: Fonts, right: string, brand: BrandPainter): HeaderPlan {
  const ops: Array<(page: PDFPage) => void> = [];
  const left = CONTENT.left;
  const w = CONTENT.width;
  let y = CONTENT.top + 6;
  if (brand.logo) {
    const lg = brand.logo;
    const box = logoPlacement(lg, { left, right: CONTENT.right }, 0.8);
    const top = y - 2;
    ops.push((p) => p.drawImage(lg.image, { x: box.x, y: top - box.h, width: box.w, height: box.h }));
    y -= box.h + 4;
  }
  const rightW = right ? width(f.bold, right, 8.5) : 0;
  if (right) ops.push((p) => text(p, right, CONTENT.right - rightW, A4.height - MARGIN.top + 16, 8.5, f.bold, GREY));

  const titleLines = wrapText(toWinAnsi(data.paper.title || "Untitled worksheet"), w - rightW - 16, (t) => brand.titleFont.widthOfTextAtSize(t, 17)).slice(0, 2);
  for (const line of titleLines) {
    y -= 18;
    const at = y;
    ops.push((p) => text(p, line, left, at, 17, brand.titleFont));
    y -= 4;
  }
  if (data.syllabus) {
    const s = data.syllabus;
    const sub = `${s.qualification} \u00b7 ${s.subject} (${s.code})`;
    const line = truncateToWidth(toWinAnsi(sub), w, (t) => f.regular.widthOfTextAtSize(t, 9.5));
    y -= 11;
    const at = y;
    ops.push((p) => text(p, line, left, at, 9.5, f.regular, GREY));
    y -= 3;
  }

  // Name ______  Date ______  Score ___ / total
  y -= 24;
  const at = y;
  const total = String(totalMarks(data));
  const labelGap = 5;
  const dateLine = 96;
  const scoreLine = 34;
  const gap = 20;
  const nameW = width(f.bold, "Name", 10.5);
  const dateW = width(f.bold, "Date", 10.5);
  const scoreW = width(f.bold, "Score", 10.5);
  const totalW = width(f.bold, `/ ${total}`, 10.5);
  const fixed = nameW + labelGap + gap + dateW + labelGap + dateLine + gap + scoreW + labelGap + scoreLine + 6 + totalW;
  const nameLine = Math.max(90, w - fixed);
  ops.push((p) => {
    let x = left;
    const field = (label: string, lw: number, line: number) => {
      text(p, label, x, at, 10.5, f.bold);
      p.drawLine({ start: { x: x + lw + labelGap, y: at - 2 }, end: { x: x + lw + labelGap + line, y: at - 2 }, thickness: 0.75, color: INK });
      x += lw + labelGap + line + gap;
    };
    field("Name", nameW, nameLine);
    field("Date", dateW, dateLine);
    text(p, "Score", x, at, 10.5, f.bold);
    p.drawLine({ start: { x: x + scoreW + labelGap, y: at - 2 }, end: { x: x + scoreW + labelGap + scoreLine, y: at - 2 }, thickness: 0.75, color: INK });
    text(p, `/ ${total}`, x + scoreW + labelGap + scoreLine + 6, at, 10.5, f.bold);
  });

  const notes = [worksheetNotes(data.paper.instructions), brand.custom ? brand.settings.cover.extraInstructions.trim() : ""].filter(Boolean).join(" ");
  if (notes) {
    const lines = wrapText(toWinAnsi(`Notes: ${notes}`), w, (t) => f.italic.widthOfTextAtSize(t, 9)).slice(0, 3);
    y -= 8;
    for (const line of lines) {
      y -= 12;
      const ly = y;
      ops.push((p) => text(p, line, left, ly, 9, f.italic, GREY));
    }
  }
  y -= 9;
  const ruleY = y;
  ops.push((p) => p.drawLine({ start: { x: left, y: ruleY }, end: { x: CONTENT.right, y: ruleY }, thickness: 1, color: brand.accent }));
  return { bottom: y, draw: (p) => ops.forEach((o) => o(p)) };
}

/** Header of the standalone mark scheme: label, title, board / subject, totals. */
function planMarkschemeHeader(data: RenderData, f: Fonts, brand: BrandPainter): HeaderPlan {
  const ops: Array<(page: PDFPage) => void> = [];
  const left = CONTENT.left;
  const w = CONTENT.width;
  let y = CONTENT.top + 6;
  if (brand.logo) {
    const lg = brand.logo;
    const box = logoPlacement(lg, { left, right: CONTENT.right }, 0.8);
    const top = y - 2;
    ops.push((p) => p.drawImage(lg.image, { x: box.x, y: top - box.h, width: box.w, height: box.h }));
    y -= box.h + 4;
  }
  y -= 10;
  const labelAt = y;
  ops.push((p) => text(p, "MARK SCHEME", left, labelAt, 9, f.bold, GREY));
  y -= 8;
  for (const line of wrapText(toWinAnsi(data.paper.title || "Untitled paper"), w, (t) => brand.titleFont.widthOfTextAtSize(t, 19)).slice(0, 3)) {
    y -= 20;
    const at = y;
    ops.push((p) => text(p, line, left, at, 19, brand.titleFont));
    y -= 3;
  }
  if (data.syllabus) {
    const s = data.syllabus;
    const sub = `${s.board_short ?? s.board} \u00b7 ${s.qualification} \u00b7 ${s.subject} (${s.code})`;
    for (const line of wrapText(toWinAnsi(sub), w, (t) => f.regular.widthOfTextAtSize(t, 10.5)).slice(0, 2)) {
      y -= 14;
      const at = y;
      ops.push((p) => text(p, line, left, at, 10.5, f.regular, GREY));
    }
  }
  y -= 14;
  const totalsAt = y;
  const n = data.items.length;
  ops.push((p) => text(p, `${n} question${n === 1 ? "" : "s"} \u00b7 ${marksLabel(totalMarks(data))} in total`, left, totalsAt, 9.5, f.regular, GREY));
  y -= 10;
  const ruleY = y;
  ops.push((p) => p.drawLine({ start: { x: left, y: ruleY }, end: { x: CONTENT.right, y: ruleY }, thickness: 1, color: brand.accent }));
  return { bottom: y, draw: (p) => ops.forEach((o) => o(p)) };
}

export async function buildPaperPdf(data: RenderData, opts: RenderOptions): Promise<Uint8Array> {
  const copy: PdfCopy = opts.copy ?? (opts.teacher ? "teacher" : "student");
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    // Question numbers follow the subject: Times for maths, Helvetica for the rest.
    number: await doc.embedFont(usesSerif(data.syllabus?.subject) ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold),
  };
  const title = data.paper.title || "Untitled paper";
  const brandRight = opts.institution ?? (data.syllabus ? `${data.syllabus.code} ${data.syllabus.subject}` : "");
  const runningRight = copy === "teacher" ? "Teacher copy" : copy === "markscheme" ? "Mark scheme" : brandRight;
  const pageInfo: PageInfo[] = [];
  const addPages = (from: number, info: PageInfo = {}) => {
    for (let i = from; i < doc.getPageCount(); i++) pageInfo.push(info);
  };

  const brand = await createBrandPainter({
    doc,
    fonts,
    title,
    subject: data.syllabus?.subject ?? "",
    code: data.syllabus?.code ?? "",
    institution: opts.institution,
    copyLabel: copy === "teacher" ? "Teacher copy" : copy === "markscheme" ? "Mark scheme" : null,
    defaultRight: runningRight,
    siteHost: opts.siteHost ?? "papawiz.vercel.app",
    platform: opts.watermark,
    branding: opts.branding,
  });

  if (copy === "markscheme") drawMarkscheme(doc, data, fonts, pageInfo, brand);
  else await drawPaper(doc, data, opts, fonts, copy, runningRight, pageInfo, addPages, brand);

  // Header, footer and watermarks on every page (see branding.ts).
  const pages = doc.getPages();
  // Student and teacher copies get the paper furniture of frame.ts (page number, footer, Turn over) unless a template draws its own.
  const furniture = copy !== "markscheme" && !brand.custom;
  const exam = paperKind(data) === "exam";
  pages.forEach((page, i) => {
    const info = pageInfo[i];
    if (copy !== "markscheme" && !info?.cover && !info?.blank) {
      drawFrame(page, {
        fonts,
        layout: layoutFor(data),
        title,
        index: i,
        total: pages.length,
        exam,
        platform: opts.watermark,
        siteHost: opts.siteHost ?? "papawiz.vercel.app",
        copyLabel: copy === "teacher" ? "Teacher copy" : null,
        customChrome: !furniture,
        hideTopNumber: !!info?.bare,
        nextIsBlank: !!pageInfo[i + 1]?.blank,
      });
    }
    if (info?.blank) drawBlankPage(page, fonts);
    // Our own furniture stands in for the template chrome, except on the mark scheme, which keeps the running header.
    brand.paintPage(page, i, pages.length, !info?.bare, !furniture && !info?.cover);
  });

  doc.setTitle(toWinAnsi(copy === "markscheme" ? `${title} - mark scheme` : title));
  doc.setAuthor(opts.institution ? toWinAnsi(opts.institution) : "papawiz");
  doc.setCreator("papawiz");
  doc.setProducer("papawiz");
  doc.setCreationDate(new Date());
  return doc.save({ useObjectStreams: true });
}

// ---------------------------------------------------------------------------------------------
// Student and teacher copies

async function drawPaper(
  doc: PDFDocument,
  data: RenderData,
  opts: RenderOptions,
  fonts: Fonts,
  copy: PdfCopy,
  runningRight: string,
  pageInfo: PageInfo[],
  addPages: (from: number, info?: PageInfo) => void,
  brand: BrandPainter,
) {
  const teacher = copy === "teacher";
  const worksheet = paperKind(data) === "worksheet";
  const mcq = !worksheet && isMcqPaper(data);
  const body = await bodyFonts(doc, data);

  // Embed every crop first: the layout needs their sizes.
  const segments = await Promise.all(data.items.map((item, i) => embedCrop(doc, item, opts.crops[i] ?? null)));

  // A template can switch the cover off: the paper then opens with the compact name / date / score header.
  const compact = worksheet || (brand.custom && !brand.settings.cover.show);
  let header: HeaderPlan | null = null;
  let coverPage: PDFPage | null = null;
  if (compact) {
    header = planWorksheetHeader(data, fonts, runningRight, brand);
  } else {
    coverPage = doc.addPage([A4.width, A4.height]); // drawn once the page count is known
    pageInfo.push({ bare: true, cover: true });
  }

  const blockPad = 10;
  const teacherLines = teacher ? answerLinesFor(data, fonts, "teacher", CONTENT.width - blockPad * 2) : [];
  // AI-made questions have no crop: their text is typeset as rows (ai-item.ts), followed by the answer block on the teacher copy.
  const measureLine = (font: AnswerFont, size: number, t: string) => fontOf(body, font).widthOfTextAtSize(t, size);
  const lines: AnswerLine[][] = data.items.map((item, i) =>
    item.ai ? [...buildAiQuestionLines(item, { number: i + 1, width: CONTENT.width }, measureLine), ...(teacherLines[i] ?? [])] : (teacherLines[i] ?? []),
  );
  const boxes: QuestionBox[] = data.items.map((item, i) => {
    const segs = segments[i];
    const numberX = cropAsset(item)?.meta?.number_x_pt ?? null;
    const base = { numberX, badge: isRemarked(item) && !item.ai, rows: teacher || item.ai ? rowsOf(lines[i]!) : undefined };
    if (item.ai) return { ...base, segments: [] };
    if (!segs) return { ...base, segments: [{ ...PLACEHOLDER }] };
    return { ...base, segments: segs.map((s) => ({ width: s.width, height: s.height, x: s.x })) };
  });
  const closing = !teacher;
  const layout = layoutQuestions(boxes, {
    firstPageTop: header?.bottom,
    keepTogether: true,
    gap: mcq ? SPACING.questionTight : SPACING.question,
    spread: mcq ? 8 : 26,
    endRow: closing ? END_ROW : undefined,
  });

  const first = doc.getPageCount();
  const questionPages: PDFPage[] = [];
  for (let p = 0; p < layout.pages; p++) questionPages.push(doc.addPage([A4.width, A4.height]));
  addPages(first);
  if (compact && questionPages[0]) {
    pageInfo[first] = { bare: true };
    header!.draw(questionPages[0]);
  }

  // Exam papers are printed double-sided: an odd page count gets a blank page at the end.
  const blank = needsBlankPage((coverPage ? 1 : 0) + layout.pages, { exam: !worksheet, student: copy === "student" });
  const totalPages = (coverPage ? 1 : 0) + layout.pages + (blank ? 1 : 0);
  if (coverPage) {
    drawCover(coverPage, {
      data,
      fonts,
      brand,
      layout: layoutFor(data),
      pages: totalPages,
      institution: opts.institution ?? (brand.custom ? brand.settings.institution : null) ?? null,
      teacher,
      date: coverDate(data),
    });
  }

  for (const pl of layout.placements) {
    const page = questionPages[pl.page]!;
    const seg = segments[pl.question]?.[pl.segment];
    if (seg?.embedded) {
      page.drawPage(seg.embedded, { x: pl.x, y: pl.y, width: pl.width, height: pl.height });
    } else {
      page.drawRectangle({ x: pl.x, y: pl.y, width: pl.width, height: pl.height, borderColor: LIGHT, borderWidth: 1, borderDashArray: [4, 3] });
      text(page, "This question couldn't be loaded. Please download the paper again.", pl.x + 12, pl.y + pl.height / 2 - 4, 10, fonts.italic, GREY);
    }
    // Our number sits where the board's sits (the crop starts right of it).
    if (pl.number) text(page, String(pl.question + 1), pl.number.x, pl.number.y, 11, fonts.number);
    if (pl.badge) {
      // The board's marks are printed inside the crop; this quietly shows the teacher's re-mark.
      const label = `re-marked [${marksLabel(data.items[pl.question]!.marks)}]`;
      const bw = width(fonts.italic, label, 7) + 10;
      const bx = CONTENT.right - bw;
      const by = pl.badge.y + 1;
      page.drawRectangle({ x: bx, y: by, width: bw, height: pl.badge.height - 3, borderColor: LIGHT, borderWidth: 0.5 });
      text(page, label, bx + 5, by + 3, 7, fonts.italic, GREY);
    }
  }

  if (teacher || data.items.some((i) => i.ai)) drawAnswerBlocks(questionPages, layout.rowPlacements, lines, fonts, teacher, body);

  if (layout.end) {
    drawEnd(questionPages[layout.end.page]!, fonts, layout.end.y, brand.custom ? brand.accent : null, worksheet ? "end of worksheet." : "end of paper.");
  }
  if (blank) {
    doc.addPage([A4.width, A4.height]);
    pageInfo.push({ blank: true, bare: true });
  }

  if (teacher) {
    const before = doc.getPageCount();
    drawTeacherBackMatter(doc, data, fonts);
    addPages(before);
  }
}

async function bodyFonts(doc: PDFDocument, data: RenderData): Promise<BodyFonts> {
  if (usesSerif(data.syllabus?.subject)) {
    return { regular: await doc.embedFont(StandardFonts.TimesRoman), bold: await doc.embedFont(StandardFonts.TimesRomanBold), italic: await doc.embedFont(StandardFonts.TimesRomanItalic) };
  }
  return { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), italic: await doc.embedFont(StandardFonts.HelveticaOblique) };
}

/** "22 December 2026" (Bangladesh time) from the paper's creation date. */
function coverDate(data: RenderData): string {
  const d = new Date(data.paper.created_at);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" }).format(d);
  } catch {
    return "";
  }
}

/** Draw the rows the layout placed. `tinted`: the teacher's shaded blocks; otherwise plain text (mark scheme). */
function drawAnswerBlocks(pages: PDFPage[], rows: ReturnType<typeof layoutQuestions>["rowPlacements"], lines: AnswerLine[][], f: Fonts, tinted: boolean, qf: BodyFonts = f) {
  const pad = tinted ? 10 : 0;
  /** The line a placed row draws; a "continued" row takes the block of the next real line after it. */
  const lineOf = (i: number): AnswerLine | undefined => {
    const r = rows[i]!;
    if (r.row >= 0) return lines[r.question]![r.row];
    for (let j = i + 1; j < rows.length && rows[j]!.question === r.question; j++) {
      const l = rows[j]!.row >= 0 ? lines[r.question]![rows[j]!.row] : undefined;
      if (l && !l.spacer) return l;
    }
    return undefined;
  };
  if (tinted) {
    // One shaded box per question, page and block (mark scheme / worked solution).
    const extents = new Map<string, { page: number; solution: boolean; min: number; max: number }>();
    rows.forEach((r, i) => {
      const line = lineOf(i);
      if (line?.spacer || line?.block === "question") return;
      const solution = line?.block === "solution";
      const key = `${r.question}:${r.page}:${solution}`;
      const e = extents.get(key) ?? { page: r.page, solution, min: Infinity, max: -Infinity };
      e.min = Math.min(e.min, r.y);
      e.max = Math.max(e.max, r.y + r.height);
      extents.set(key, e);
    });
    for (const e of extents.values()) {
      const page = pages[e.page]!;
      const h = e.max - e.min + 8;
      if (e.solution) {
        page.drawRectangle({ x: CONTENT.left, y: e.min - 4, width: CONTENT.width, height: h, color: SOLUTION_TINT, borderColor: SOLUTION_EDGE, borderWidth: 0.75, borderDashArray: [3, 2] });
        page.drawRectangle({ x: CONTENT.left, y: e.min - 4, width: 3, height: h, color: SOLUTION_EDGE });
      } else {
        page.drawRectangle({ x: CONTENT.left, y: e.min - 4, width: CONTENT.width, height: h, color: TINT, borderColor: LIGHT, borderWidth: 0.5 });
        page.drawRectangle({ x: CONTENT.left, y: e.min - 4, width: 3, height: h, color: ACCENT });
      }
    }
  }
  rows.forEach((r, i) => {
    const page = pages[r.page]!;
    if (r.row < 0) {
      const block = lineOf(i)?.block;
      const label = block === "solution" ? "Worked solution" : block === "question" ? "Question" : "Answer / mark scheme";
      text(page, `${label}${block === "question" ? " " : ", question "}${r.question + 1} (continued)`, CONTENT.left + (block === "question" ? 0 : pad), baselineIn(r.y, r.height, 8.5), 8.5, f.italic, GREY);
      return;
    }
    const line = lines[r.question]![r.row]!;
    if (line.spacer) return;
    if (!tinted && line.heading && r.question > 0) {
      page.drawLine({ start: { x: CONTENT.left, y: r.y + r.height + 3 }, end: { x: CONTENT.right, y: r.y + r.height + 3 }, thickness: 0.5, color: LIGHT });
    }
    const x = CONTENT.left + (line.block === "question" ? 0 : pad) + line.indent;
    const base = baselineIn(r.y, r.height, line.size);
    if (line.block === "question") {
      drawQuestionLine(page, line as QLine, f, qf, x, base);
      return;
    }
    text(page, line.text, x, base, line.size, fontOf(f, line.font), line.grey ? GREY : INK);
  });
}

/**
 * One line of an AI-made question, typeset like a real paper: bold number at the number position, "(a)" labels in bold,
 * [marks] at the right edge, dotted answer lines, and the "AI-made" tag as a small pill at the right.
 */
function drawQuestionLine(page: PDFPage, line: QLine, f: Fonts, qf: BodyFonts, x: number, base: number) {
  const font = line.font === "bold" ? qf.bold : line.font === "italic" ? qf.italic : qf.regular;
  const color = line.grey ? GREY : INK;
  if (line.num) text(page, line.num, DEFAULT_NUMBER_X, base, 11, f.number);
  if (line.tag) {
    const w = width(f.bold, line.text, line.size) + 10;
    const bx = CONTENT.right - w;
    page.drawRectangle({ x: bx, y: base - 2.5, width: w, height: line.size + 5, borderColor: LIGHT, borderWidth: 0.5 });
    text(page, line.text, bx + 5, base, line.size, f.bold, GREY);
    return;
  }
  const label = line.lab ? /^(\([A-Za-z0-9]{1,6}\))\s+(.*)$/.exec(line.text) : null;
  if (label) {
    text(page, label[1]!, x, base, line.size, qf.bold, color);
    text(page, label[2]!, x + width(qf.bold, label[1]!, line.size) + 4, base, line.size, font, color);
  } else if (line.text) {
    text(page, line.text, x, base, line.size, font, color);
  }
  if (line.marks !== undefined) {
    const m = `[${line.marks}]`;
    text(page, m, CONTENT.right - width(qf.regular, m, line.size), base, line.size, qf.regular, color);
  }
  if (line.rule) {
    page.drawLine({ start: { x, y: base - 3 }, end: { x: CONTENT.right - 2, y: base - 3 }, thickness: 0.9, color: rgb(0.3, 0.3, 0.32), dashArray: [0.1, 2.5], lineCap: LineCapStyle.Round });
  }
}

// ---------------------------------------------------------------------------------------------
// Standalone mark scheme

function drawMarkscheme(doc: PDFDocument, data: RenderData, f: Fonts, pageInfo: PageInfo[], brand: BrandPainter) {
  const header = planMarkschemeHeader(data, f, brand);
  const lines = answerLinesFor(data, f, "markscheme", CONTENT.width);
  const layout = layoutQuestions(
    data.items.map((_, i) => ({ segments: [], rows: rowsOf(lines[i]!) })),
    { firstPageTop: header.bottom },
  );
  const pages: PDFPage[] = [];
  for (let p = 0; p < layout.pages; p++) {
    pages.push(doc.addPage([A4.width, A4.height]));
    pageInfo.push(p === 0 ? { bare: true } : {});
  }
  header.draw(pages[0]!);
  drawAnswerBlocks(pages, layout.rowPlacements, lines, f, false);
}

// ---------------------------------------------------------------------------------------------
// Teacher copy back matter: answer grid and sources

function drawTeacherBackMatter(doc: PDFDocument, data: RenderData, f: Fonts) {
  const left = CONTENT.left;
  const w = CONTENT.width;
  let page = doc.addPage([A4.width, A4.height]);
  let y = CONTENT.top - 24;

  const newPage = () => {
    page = doc.addPage([A4.width, A4.height]);
    y = CONTENT.top - 10;
  };
  const ensure = (h: number) => {
    if (y - h < CONTENT.bottom + 6) newPage();
  };
  const line = (s: string, size: number, font: PDFFont, color = INK, indent = 0, leading = size * 1.35) => {
    for (const l of wrapText(toWinAnsi(s), w - indent, (t) => font.widthOfTextAtSize(t, size))) {
      ensure(leading);
      text(page, l, left + indent, y, size, font, color);
      y -= leading;
    }
  };

  line("Answer grid & sources", 18, f.bold, INK, 0, 24);
  line("Teacher copy. Keep this part away from students.", 9.5, f.italic, GREY);
  y -= 10;

  // Multiple-choice keys as a grid
  const keys = data.items
    .map((item, i) => ({ n: i + 1, item, key: item.answers.find((a) => a.type === "mcq_key")?.value?.trim() ?? aiMcqKey(item) }))
    .filter((k) => k.item.type === "multiple_choice" || k.key);
  if (keys.length > 0) {
    line("Multiple choice answers", 11, f.bold);
    y -= 2;
    const cols = 8;
    const cell = { width: w / cols, height: 22 };
    let start = 0;
    while (start < keys.length) {
      const fitRows = Math.max(1, Math.floor((y - CONTENT.bottom - 6) / cell.height));
      const take = Math.min(keys.length - start, fitRows * cols);
      if (take <= 0) {
        newPage();
        continue;
      }
      const slice = keys.slice(start, start + take);
      for (const c of gridCells(slice.length, cols, cell, { x: left, top: y })) {
        const k = slice[c.index]!;
        page.drawRectangle({ x: c.x, y: c.y, width: c.width, height: c.height, borderColor: LIGHT, borderWidth: 0.75 });
        text(page, String(k.n), c.x + 6, c.y + 7, 9, f.regular, GREY);
        text(page, k.key ?? "-", c.x + c.width - 16, c.y + 7, 10, f.bold);
      }
      y -= gridRows(slice.length, cols) * cell.height;
      start += take;
      if (start < keys.length) newPage();
    }
    y -= 16;
  }

  ensure(60);
  line("Sources", 11, f.bold);
  y -= 2;
  const s = data.syllabus;
  data.items.forEach((item, i) => {
    const facts = item.ai ? "" : [item.difficulty ?? "", typeLabel(item.type)].filter(Boolean).join(", ");
    const src = item.ai ? aiSourceLine(item) : sourceLong(s ? (s.board_short ?? s.board) : null, s?.code ?? null, item.source, item.question_number);
    line(`${i + 1}.  ${src}${facts ? ` (${facts})` : ""}`, 9, f.regular, GREY, 0, 12.5);
  });
}
