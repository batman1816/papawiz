/**
 * Builds the paper PDF with pdf-lib: a cover page, the question crops flowed down A4 pages,
 * and (teacher copy) answers, mark schemes and sources. Layout maths live in ./layout.ts.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFEmbeddedPage, type PDFFont, type PDFPage } from "pdf-lib";
import { instructionLines, sourceLong, typeLabel } from "@/features/papers/format";
import { A4, CONTENT, MARGIN, centredRotatedText, formatDuration, gridCells, gridRows, layoutQuestions, type QuestionBox } from "./layout";
import { contentToText, toWinAnsi, truncateToWidth, wrapText } from "./text";
import { cropAsset, type RenderData, type RenderItem } from "./types";

export type RenderOptions = {
  /** Free plan: diagonal watermark and "made free with" footer. */
  watermark: boolean;
  /** Premium branding: printed on the cover and in the header. */
  institution: string | null;
  /** Append answers, mark schemes and sources. */
  teacher: boolean;
  /** Crop PDF bytes per item (same order as `data.items`); null when it couldn't be fetched. */
  crops: Array<Uint8Array | null>;
  siteHost?: string;
};

const INK = rgb(0, 0, 0);
const GREY = rgb(0.38, 0.38, 0.4);
const LIGHT = rgb(0.75, 0.75, 0.77);
const PLACEHOLDER = { width: 420, height: 64 };

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; number: PDFFont };
type PageKind = "cover" | "questions" | "answers";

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

function stripOriginalNumber(label: string | null, original: string | null): string {
  if (!label) return "";
  const l = label.trim();
  if (original && l.startsWith(original)) return l.slice(original.length).trim();
  return l;
}

export async function buildPaperPdf(data: RenderData, opts: RenderOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    // Cambridge papers set question numbers in a serif, Pearson Edexcel in a sans.
    number: await doc.embedFont(/pearson|edexcel/i.test(`${data.syllabus?.board ?? ""} ${data.syllabus?.board_short ?? ""}`) ? StandardFonts.HelveticaBold : StandardFonts.TimesRomanBold),
  };
  const title = data.paper.title || "Untitled paper";
  const kinds: PageKind[] = [];

  // Embed every crop first: the layout needs their sizes.
  const segments = await Promise.all(data.items.map((item, i) => embedCrop(doc, item, opts.crops[i] ?? null)));

  drawCover(doc, data, opts, fonts);
  kinds.push("cover");

  // Questions
  const boxes: QuestionBox[] = data.items.map((item, i) => {
    const segs = segments[i];
    const numberX = cropAsset(item)?.meta?.number_x_pt;
    if (!segs) return { numberX: numberX ?? null, segments: [{ ...PLACEHOLDER }] };
    return { numberX: numberX ?? null, segments: segs.map((s) => ({ width: s.width, height: s.height, x: s.x })) };
  });
  const layout = layoutQuestions(boxes);
  const questionPages: PDFPage[] = [];
  for (let p = 0; p < layout.pages; p++) {
    questionPages.push(doc.addPage([A4.width, A4.height]));
    kinds.push("questions");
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
    if (pl.number) text(page, String(pl.question + 1), pl.number.x, pl.number.y, 11.5, fonts.number);
  }

  if (opts.teacher) {
    const before = doc.getPageCount();
    drawTeacherSection(doc, data, fonts);
    for (let i = before; i < doc.getPageCount(); i++) kinds.push("answers");
  }

  // Header, footer and watermark on every page (the watermark goes on top: crops are opaque).
  const pages = doc.getPages();
  const total = pages.length;
  const brandRight = opts.institution ?? (data.syllabus ? `${data.syllabus.code} ${data.syllabus.subject}` : "");
  pages.forEach((page, i) => {
    const kind = kinds[i] ?? "questions";
    if (kind !== "cover") {
      const right = kind === "answers" ? "Teacher copy" : brandRight;
      const rightW = right ? width(fonts.bold, right, 8) : 0;
      const t = truncateToWidth(toWinAnsi(title), CONTENT.width - rightW - 24, (s) => fonts.regular.widthOfTextAtSize(s, 8));
      text(page, t, CONTENT.left, A4.height - MARGIN.top + 22, 8, fonts.regular, GREY);
      if (right) text(page, right, CONTENT.right - rightW, A4.height - MARGIN.top + 22, 8, fonts.bold, GREY);
      page.drawLine({ start: { x: CONTENT.left, y: A4.height - MARGIN.top + 14 }, end: { x: CONTENT.right, y: A4.height - MARGIN.top + 14 }, thickness: 0.5, color: LIGHT });
    }
    page.drawLine({ start: { x: CONTENT.left, y: MARGIN.bottom - 12 }, end: { x: CONTENT.right, y: MARGIN.bottom - 12 }, thickness: 0.5, color: LIGHT });
    const pageLabel = `Page ${i + 1} of ${total}`;
    text(page, pageLabel, CONTENT.right - width(fonts.regular, pageLabel, 8), MARGIN.bottom - 24, 8, fonts.regular, GREY);
    if (opts.watermark) {
      text(page, `made free with ${opts.siteHost ?? "papawiz.vercel.app"}`, CONTENT.left, MARGIN.bottom - 24, 8, fonts.bold, GREY);
      const size = 120;
      const w = fonts.bold.widthOfTextAtSize("papawiz", size);
      const cap = fonts.bold.heightAtSize(size, { descender: false }) * 0.72;
      const at = centredRotatedText(w, cap, 35);
      page.drawText("papawiz", { x: at.x, y: at.y, size, font: fonts.bold, color: rgb(0.5, 0.5, 0.52), opacity: 0.085, rotate: degrees(35) });
    }
  });

  doc.setTitle(toWinAnsi(title));
  doc.setAuthor(opts.institution ? toWinAnsi(opts.institution) : "papawiz");
  doc.setCreator("papawiz");
  doc.setProducer("papawiz");
  doc.setCreationDate(new Date());
  return doc.save({ useObjectStreams: true });
}

// ---------------------------------------------------------------------------------------------
// Cover

function drawCover(doc: PDFDocument, data: RenderData, opts: RenderOptions, f: Fonts) {
  const page = doc.addPage([A4.width, A4.height]);
  const left = CONTENT.left;
  const right = CONTENT.right;
  const w = right - left;
  let y = A4.height - 64;

  // Brand line
  if (opts.institution) {
    const inst = truncateToWidth(toWinAnsi(opts.institution), w * 0.7, (s) => f.bold.widthOfTextAtSize(s, 13));
    text(page, inst, left, y, 13, f.bold);
  } else if (opts.watermark) {
    text(page, "papawiz", left, y, 12, f.bold);
  }
  if (data.syllabus) {
    const code = data.syllabus.code;
    text(page, code, right - width(f.bold, code, 12), y, 12, f.bold);
  }
  y -= 14;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 2, color: INK });

  // Title
  y -= 44;
  const titleLines = wrapText(toWinAnsi(data.paper.title || "Untitled paper"), w, (s) => f.bold.widthOfTextAtSize(s, 26)).slice(0, 4);
  for (const line of titleLines) {
    text(page, line, left, y, 26, f.bold);
    y -= 31;
  }

  // Board / qualification / subject + code
  if (data.syllabus) {
    const s = data.syllabus;
    const sub = `${s.qualification} \u00b7 ${s.subject} (${s.code})`;
    for (const line of wrapText(toWinAnsi(sub), w, (t) => f.regular.widthOfTextAtSize(t, 12)).slice(0, 2)) {
      text(page, line, left, y + 4, 12, f.regular, GREY);
      y -= 16;
    }
  }

  // Facts: time, total marks, questions
  y -= 22;
  const facts: Array<[string, string]> = [
    ["Time", formatDuration(data.paper.duration_minutes) || "-"],
    ["Total marks", String(data.paper.total_marks)],
    ["Questions", String(data.items.length)],
  ];
  const cellW = w / facts.length;
  facts.forEach(([label, value], i) => {
    const x = left + i * cellW;
    page.drawRectangle({ x, y: y - 46, width: cellW, height: 52, borderColor: INK, borderWidth: 1 });
    text(page, label.toUpperCase(), x + 10, y - 8, 7.5, f.bold, GREY);
    text(page, value, x + 10, y - 32, 15, f.bold);
  });
  y -= 82;

  // Candidate boxes
  const box = (label: string, x: number, bw: number) => {
    text(page, label.toUpperCase(), x, y, 7.5, f.bold, GREY);
    page.drawRectangle({ x, y: y - 34, width: bw, height: 28, borderColor: INK, borderWidth: 1 });
  };
  box("Candidate name", left, w);
  y -= 54;
  box("Candidate number", left, w * 0.48);
  box("Class / date", left + w * 0.52, w * 0.48);
  y -= 64;

  // Instructions and information
  const heading = (s: string) => {
    text(page, s.toUpperCase(), left, y, 9, f.bold);
    y -= 16;
  };
  const bullet = (s: string) => {
    const lines = wrapText(toWinAnsi(s), w - 16, (t) => f.regular.widthOfTextAtSize(t, 11));
    lines.forEach((line, i) => {
      if (i === 0) text(page, "\u2022", left + 2, y, 11, f.regular);
      text(page, line, left + 16, y, 11, f.regular);
      y -= 15;
    });
    y -= 2;
  };
  heading("Instructions");
  for (const line of instructionLines(data.paper.instructions)) {
    if (y < 150) break;
    bullet(line);
  }
  y -= 12;
  heading("Information");
  bullet(`The total mark for this paper is ${data.paper.total_marks}.`);
  bullet(`This paper has ${data.items.length} question${data.items.length === 1 ? "" : "s"}.`);
}

// ---------------------------------------------------------------------------------------------
// Teacher copy: answers, mark schemes and sources

function drawTeacherSection(doc: PDFDocument, data: RenderData, f: Fonts) {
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

  line("Answers, mark scheme & sources", 18, f.bold, INK, 0, 24);
  line("Teacher copy. Keep this part away from students.", 9.5, f.italic, GREY);
  y -= 10;

  // Multiple-choice keys as a grid
  const keys = data.items
    .map((item, i) => ({ n: i + 1, item, key: item.answers.find((a) => a.type === "mcq_key")?.value?.trim() ?? null }))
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

  const s = data.syllabus;
  data.items.forEach((item, i) => {
    const n = i + 1;
    ensure(60);
    page.drawLine({ start: { x: left, y: y + 10 }, end: { x: left + w, y: y + 10 }, thickness: 0.5, color: LIGHT });
    y -= 6;
    const headline = `Question ${n}`;
    text(page, headline, left, y, 11.5, f.bold);
    const facts = [`${item.marks} mark${item.marks === 1 ? "" : "s"}`, item.difficulty ?? "", typeLabel(item.type)].filter(Boolean).join(" \u00b7 ");
    text(page, facts, left + width(f.bold, headline, 11.5) + 10, y, 9.5, f.regular, GREY);
    y -= 15;
    line(`Source: ${sourceLong(s ? (s.board_short ?? s.board) : null, s?.code ?? null, item.source, item.question_number)}`, 9, f.regular, GREY);

    const labels = new Map(item.parts.map((p) => [p.id, stripOriginalNumber(p.label, item.question_number)]));
    const answers = item.answers.filter((a) => a.value && a.value.trim());
    for (const a of answers) {
      const label = a.part_id ? labels.get(a.part_id) : "";
      line(`Answer${label ? ` ${n}${label}` : ""}: ${a.value!.trim()}`, 9.5, f.bold, INK, 0);
    }

    const schemes = item.mark_scheme
      .map((m) => ({ label: m.part_id ? labels.get(m.part_id) ?? "" : "", text: contentToText(m.content), guidance: typeof m.guidance === "string" ? m.guidance.trim() : contentToText(m.guidance) }))
      .filter((m) => m.text || m.guidance);
    if (schemes.length > 0) {
      for (const m of schemes) {
        if (m.label) line(`${n}${m.label}`, 9.5, f.bold, INK, 0, 13);
        if (m.text) line(m.text, 9.5, f.regular, INK, m.label ? 10 : 0, 12.5);
        if (m.guidance) line(`Guidance: ${m.guidance}`, 9, f.italic, GREY, m.label ? 10 : 0, 12);
      }
    } else if (!(item.type === "multiple_choice" && answers.length > 0)) {
      line("Mark scheme not available for this question.", 9.5, f.italic, GREY);
    }
    y -= 14;
  });
}
