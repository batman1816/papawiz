/**
 * The front cover of an exam paper. Two layouts that follow the conventions of real papers (never their identity):
 *  - "cambridge": wordmark on top, candidate name box, centre / candidate number digit boxes, subject block,
 *    INSTRUCTIONS and INFORMATION bullets, "this document has N pages", [Turn over.
 *  - "edexcel": a framed block (candidate boxes, title, time, "you must have", total marks), then
 *    Instructions / Information / Advice, "Turn over" at the foot.
 * The wording is chosen by subject and paper type here (pure, unit-tested); `drawCover` only draws.
 * Our PapaWiz wordmark sits where the board's logo sits. A template's logo or institution replaces it.
 */
import { rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { DEFAULT_INSTRUCTIONS } from "@/features/papers/format";
import { logoPlacement, type BrandPainter } from "./branding";
import { A4, formatDuration } from "./layout";
import { aiMcqKey } from "./ai-item";
import { toWinAnsi, truncateToWidth, wrapText } from "./text";
import { totalMarks, type RenderData } from "./types";

export type PaperLayout = "cambridge" | "edexcel";
export type SubjectKind = "maths" | "science" | "commerce" | "language" | "other";

/** Pearson Edexcel papers use their own layout; every other board uses the Cambridge one. */
export function layoutFor(data: Pick<RenderData, "syllabus">): PaperLayout {
  const s = data.syllabus;
  return /pearson|edexcel/i.test(`${s?.board ?? ""} ${s?.board_short ?? ""}`) ? "edexcel" : "cambridge";
}

export function subjectKind(subject: string | null | undefined): SubjectKind {
  const s = (subject ?? "").toLowerCase();
  if (/math|statistic|further pure|mechanics/.test(s)) return "maths";
  if (/physic|chemi|biolog|science|environment|agricultur|geolog/.test(s)) return "science";
  if (/econom|business|account|commerce|finance/.test(s)) return "commerce";
  if (/english|language|literature|urdu|hindi|bangla|arabic|french|spanish|german/.test(s)) return "language";
  return "other";
}

/** Maths and the sciences are typeset in Times on the real papers of the boards we mimic for maths; everything else in Helvetica. */
export function usesSerif(subject: string | null | undefined): boolean {
  return subjectKind(subject) === "maths";
}

/** A paper that is (nearly) all multiple choice: it is answered on the paper itself and packs several questions to a page. */
export function isMcqPaper(data: Pick<RenderData, "items">): boolean {
  const n = data.items.length;
  if (n < 5) return false;
  const mcq = data.items.filter((i) => (i.ai ? aiMcqKey(i) !== null : i.type === "multiple_choice")).length;
  return mcq / n >= 0.8;
}

export type CoverText = {
  /** "Geometrical instruments, a calculator", or null. */
  need: string | null;
  instructions: string[];
  information: string[];
  /** Edexcel style only. */
  advice: string[];
};

const DEFAULT_SET = new Set<string>(DEFAULT_INSTRUCTIONS);

/** Instructions the teacher wrote themselves (the stored defaults are replaced by the per-subject ones). */
function customLines(instructions: unknown): string[] {
  const raw = Array.isArray(instructions) ? instructions : instructions && typeof instructions === "object" ? (instructions as { lines?: unknown }).lines : [];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l): l is string => typeof l === "string")
    .map((l) => l.trim())
    .filter((l) => l && !DEFAULT_SET.has(l))
    .slice(0, 12);
}

export function coverText(data: RenderData, opts: { layout: PaperLayout; extra?: string; totalLine?: boolean }): CoverText {
  const kind = subjectKind(data.syllabus?.subject);
  const mcq = isMcqPaper(data);
  const n = data.items.length;
  const total = totalMarks(data);
  const edexcel = opts.layout === "edexcel";
  const level = data.syllabus?.qualification ?? "";
  const school = /igcse|gcse|international gcse/i.test(level);
  const calc = kind === "maths" || kind === "science";

  const needs: string[] = [];
  if (mcq) needs.push("a soft pencil and a soft eraser");
  else {
    if (kind === "maths") needs.push("Geometrical instruments");
    if (calc) needs.push("a calculator");
    else if (kind === "commerce") needs.push("a calculator (optional)");
  }

  const ins: string[] = [];
  if (mcq) {
    ins.push(`Answer all ${n} questions.`);
    ins.push("For each question there are four possible answers A, B, C and D. Choose the one you consider correct and mark your choice on this question paper.");
    ins.push("Use a pencil, so that you can change your mind. Rough working may be done on the paper.");
  } else if (edexcel) {
    ins.push("Use black ink or ball-point pen.");
    ins.push("Fill in the boxes at the top of this page with your name, centre number and candidate number.");
    ins.push("Answer all questions.");
    ins.push("Answer the questions in the spaces provided - there may be more space than you need.");
    if (calc) ins.push("Calculators may be used.");
    if (kind === "maths" || kind === "science") ins.push("You must show all necessary working. Without sufficient working, correct answers may be awarded no marks.");
  } else {
    ins.push("Answer all questions.");
    ins.push("Use a black or dark blue pen. You may use an HB pencil for any diagrams or graphs.");
    ins.push("Write your name, centre number and candidate number in the boxes at the top of the page.");
    ins.push("Write your answer to each question in the space provided.");
    ins.push("Do not use an erasable pen or correction fluid.");
    ins.push("Do not write in the margins.");
    if (calc) ins.push("You should use a calculator where appropriate.");
    if (kind === "maths" || kind === "science") ins.push("You must show all necessary working clearly.");
    if (kind === "maths") {
      ins.push("Give non-exact numerical answers correct to 3 significant figures, or 1 decimal place for angles in degrees, unless a different level of accuracy is specified in the question.");
      if (school) ins.push("For pi, use either your calculator value or 3.142.");
    }
  }
  ins.push(...customLines(data.paper.instructions));
  if (opts.extra?.trim()) ins.push(opts.extra.trim());

  const info: string[] = [];
  if (opts.totalLine !== false) info.push(`The total mark for this paper is ${total}.`);
  if (mcq) {
    info.push("Each correct answer will score one mark. A mark will not be deducted for a wrong answer.");
  } else {
    info.push(edexcel ? "The marks for each question are shown in brackets - use this as a guide to how much time to spend on each question." : "The number of marks for each question or part question is shown in brackets [ ].");
  }
  if (data.items.some((i) => i.ai)) info.push("Some questions are AI-made and can be wrong. Check them before you rely on them.");

  return {
    need: needs.length > 0 ? needs.join(", ") : null,
    instructions: ins,
    information: info,
    advice: edexcel ? ["Read each question carefully before you start to answer it.", "Check your answers if you have time at the end."] : [],
  };
}

// ---------------------------------------------------------------------------------------------
// Drawing

export const PAPAWIZ_PINK = rgb(1, 0.36, 0.78);
const INK = rgb(0, 0, 0);
const GREY = rgb(0.4, 0.4, 0.42);

export type CoverFonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont };

export type CoverInput = {
  data: RenderData;
  fonts: CoverFonts;
  brand: BrandPainter;
  layout: PaperLayout;
  /** Pages of the whole paper, blank pages included. */
  pages: number;
  /** Institution text for a custom template, or null. */
  institution: string | null;
  teacher: boolean;
  /** Date printed on the cover (already formatted). */
  date: string;
};

type Ctx = CoverInput & { page: PDFPage; text: CoverText; L: number; R: number };

const top = (t: number) => A4.height - t;

function put(page: PDFPage, s: string, x: number, t: number, size: number, font: PDFFont, color = INK) {
  const safe = toWinAnsi(s);
  if (safe) page.drawText(safe, { x, y: top(t), size, font, color });
}
const wOf = (font: PDFFont, s: string, size: number) => font.widthOfTextAtSize(toWinAnsi(s), size);

/** A row of `n` joined digit boxes starting at x. */
function digitBoxes(page: PDFPage, x: number, t: number, n: number, cell: number, h: number, color = INK) {
  page.drawRectangle({ x, y: top(t + h), width: cell * n, height: h, borderColor: color, borderWidth: 0.8 });
  for (let i = 1; i < n; i++) page.drawLine({ start: { x: x + i * cell, y: top(t) }, end: { x: x + i * cell, y: top(t + h) }, thickness: 0.8, color });
}

function roundBox(page: PDFPage, x: number, t: number, w: number, h: number, r = 7, width = 1) {
  const p = `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
  page.drawSvgPath(p, { x, y: top(t), borderWidth: width, borderColor: INK });
}

/** "papawiz" wordmark with the accent dot, right edge or centre as asked. Returns its width. */
export function drawWordmark(page: PDFPage, bold: PDFFont, x: number, baseline: number, size: number, accent = PAPAWIZ_PINK): number {
  const w = bold.widthOfTextAtSize("papawiz", size);
  page.drawText("papawiz", { x, y: baseline, size, font: bold, color: INK });
  page.drawCircle({ x: x + w + size * 0.16, y: baseline + size * 0.08, size: size * 0.11, color: accent });
  return w + size * 0.3;
}

/** Where the board's logo sits: a template's logo or institution, else the PapaWiz wordmark. */
function drawBrandMark(c: Ctx, area: { left: number; right: number }, t: number, align: "centre" | "left" | "right", scale: number) {
  const { page, fonts, brand } = c;
  const accent = brand.custom ? brand.accent : PAPAWIZ_PINK;
  if (brand.custom && brand.logo) {
    const box = logoPlacement(brand.logo, area, scale);
    page.drawImage(brand.logo.image, { x: box.x, y: top(t) - box.h + 8, width: box.w, height: box.h });
    return;
  }
  if (brand.custom && c.institution) {
    const size = 15 * scale;
    const s = truncateToWidth(toWinAnsi(c.institution), (area.right - area.left) * 0.8, (x) => brand.titleFont.widthOfTextAtSize(x, size));
    const w = brand.titleFont.widthOfTextAtSize(s, size);
    const x = align === "centre" ? area.left + (area.right - area.left - w) / 2 : align === "right" ? area.right - w : area.left;
    page.drawText(s, { x, y: top(t), size, font: brand.titleFont, color: INK });
    page.drawLine({ start: { x, y: top(t) - 6 }, end: { x: x + Math.min(w, 40), y: top(t) - 6 }, thickness: 2.5, color: accent });
    return;
  }
  if (brand.custom) return; // a template without logo or institution: no wordmark at all
  const size = 24 * scale;
  const w = fonts.bold.widthOfTextAtSize("papawiz", size) + size * 0.3;
  const x = align === "centre" ? area.left + (area.right - area.left - w) / 2 : align === "right" ? area.right - w : area.left;
  drawWordmark(page, fonts.bold, x, top(t), size, accent);
}

function bullets(c: Ctx, items: string[], t: number, size: number, leading: number, limit: number, indent = 12, x0 = c.L): number {
  const { page, fonts } = c;
  let y = t;
  for (const item of items) {
    const lines = wrapText(toWinAnsi(item), c.R - x0 - indent, (s) => fonts.regular.widthOfTextAtSize(s, size));
    if (y + lines.length * leading > limit) break;
    lines.forEach((l, i) => {
      if (i === 0) page.drawCircle({ x: x0 + 3, y: top(y) + size * 0.32, size: 1.4, color: INK });
      put(page, l, x0 + indent, y, size, fonts.regular);
      y += leading;
    });
  }
  return y;
}

function teacherTag(c: Ctx, t: number) {
  if (c.teacher) put(c.page, "TEACHER COPY", c.R - wOf(c.fonts.bold, "TEACHER COPY", 8), t, 8, c.fonts.bold, GREY);
}

function practiceLine(c: Ctx, x: number, t: number, align: "left" | "right" = "left") {
  // A template paper drops our name: it is the school's paper, but still a practice paper and not an official one.
  const lines = c.brand.custom ? ["practice paper,", "not an official exam document."] : ["practice paper made with PapaWiz,", "not an official exam document."];
  lines.forEach((l, i) => {
    const w = wOf(c.fonts.regular, l, 6.5);
    put(c.page, l, align === "right" ? x - w : x, t + i * 8, 6.5, c.fonts.regular, GREY);
  });
}

function drawCambridge(c: Ctx) {
  const { page, fonts, data, L, R } = c;
  const s = data.syllabus;
  const cf = c.brand.settings.cover.fields;
  const custom = c.brand.custom;
  drawBrandMark(c, { left: L, right: R }, 62, "centre", 1);
  if (!custom) {
    page.drawLine({ start: { x: A4.width / 2 - 14, y: top(72) }, end: { x: A4.width / 2 + 14, y: top(72) }, thickness: 2.2, color: custom ? c.brand.accent : PAPAWIZ_PINK });
  }
  teacherTag(c, 50);

  // always says practice, so nobody mistakes it for an official paper
  const qual = s?.qualification ? `${s.qualification} practice paper` : "Practice paper";
  put(page, qual, L, 124, 19, c.brand.titleFont);

  const lab = (a: string, b: string, x: number, t: number) => {
    put(page, a, x, t, 7.5, fonts.regular);
    put(page, b, x, t + 9, 7.5, fonts.regular);
  };
  let t = 146;
  if (cf.candidateName || !custom) {
    lab("CANDIDATE", "NAME", L, t + 14);
    page.drawRectangle({ x: 122, y: top(t + 30), width: R - 122, height: 30, borderColor: INK, borderWidth: 0.8 });
    t += 44;
  }
  if (cf.candidateNumber || !custom) {
    lab("CENTRE", "NUMBER", L, t + 12);
    digitBoxes(page, 122, t, 5, 21.4, 26);
    lab("CANDIDATE", "NUMBER", 330, t + 12);
    digitBoxes(page, R - 4 * 21.4, t, 4, 21.4, 26);
    t += 40;
  }
  if (custom && cf.date) {
    put(page, "CLASS / DATE", L, t + 10, 7.5, fonts.regular);
    page.drawRectangle({ x: 122, y: top(t + 20), width: R - 122, height: 22, borderColor: INK, borderWidth: 0.8 });
    t += 34;
  }

  t += 6;
  page.drawLine({ start: { x: L, y: top(t) }, end: { x: R, y: top(t) }, thickness: 1.4, color: INK });
  t += 16;
  const subject = (s?.subject ?? "Paper").toUpperCase();
  put(page, subject, L, t, 10.5, fonts.bold);
  if (s?.code) put(page, s.code, R - wOf(fonts.bold, s.code, 10.5), t, 10.5, fonts.bold);
  t += 14;
  const title = truncateToWidth(toWinAnsi(data.paper.title || "Untitled paper"), (R - L) * 0.62, (x) => fonts.regular.widthOfTextAtSize(x, 9));
  put(page, title, L, t, 9, fonts.regular);
  put(page, c.date, R - wOf(fonts.bold, c.date, 9), t, 9, fonts.bold);
  const dur = cf.duration || !custom ? formatDuration(data.paper.duration_minutes) : "";
  if (dur) {
    t += 14;
    put(page, dur, R - wOf(fonts.bold, dur, 9), t, 9, fonts.bold);
  }
  t += 28;
  put(page, c.teacher ? "Teacher copy: answers and mark scheme follow each question." : "You must answer on the question paper.", L, t, 9, fonts.regular);
  if (c.text.need) {
    t += 17;
    put(page, "You will need:", L, t, 9, fonts.regular);
    const lines = wrapText(toWinAnsi(c.text.need), R - L - 76, (x) => fonts.regular.widthOfTextAtSize(x, 9));
    lines.forEach((l, i) => put(page, l, L + 76, t + i * 11.5, 9, fonts.regular));
    t += (lines.length - 1) * 11.5;
  }
  t += 18;
  page.drawLine({ start: { x: L, y: top(t) }, end: { x: R, y: top(t) }, thickness: 0.8, color: INK });
  t += 18;
  const limit = 738;
  put(page, "INSTRUCTIONS", L, t, 8.5, fonts.bold);
  t = bullets(c, c.text.instructions, t + 14, 8.5, 11.5, limit - 90);
  t += 12;
  put(page, "INFORMATION", L, t, 8.5, fonts.bold);
  bullets(c, c.text.information, t + 14, 8.5, 11.5, limit);

  page.drawLine({ start: { x: L, y: top(752) }, end: { x: R, y: top(752) }, thickness: 0.8, color: INK });
  const pages = `This document has ${c.pages} pages. Any blank pages are indicated.`;
  const total = A4.width / 2 - wOf(fonts.regular, pages, 8.5) / 2;
  put(page, "This document has ", total, 766, 8.5, fonts.regular);
  const x1 = total + wOf(fonts.regular, "This document has ", 8.5);
  put(page, String(c.pages), x1, 766, 8.5, fonts.bold);
  put(page, " pages. Any blank pages are indicated.", x1 + wOf(fonts.bold, String(c.pages), 8.5), 766, 8.5, fonts.regular);
  practiceLine(c, L, 792);
  if (c.pages > 1) put(page, "[Turn over", R - wOf(fonts.bold, "[Turn over", 9), 800, 9, fonts.bold);
}

function drawEdexcel(c: Ctx) {
  const { page, fonts, data, L, R } = c;
  const s = data.syllabus;
  const cf = c.brand.settings.cover.fields;
  const custom = c.brand.custom;
  const bx = L - 4;
  const bw = R - L + 8;
  let t = 46;
  roundBox(page, bx, t, bw, 298, 10, 1.2);
  const small = (str: string, x: number, tt: number, size = 6.8) => put(page, str, x, tt, size, fonts.regular);
  const centre = (str: string, tt: number, size: number, font: PDFFont) => put(page, str, A4.width / 2 - wOf(font, str, size) / 2, tt, size, font);
  centre("Please check the examination details below before entering your candidate information", t + 16, 7, fonts.bold);
  t += 26;
  if (cf.candidateName || !custom) {
    roundBox(page, L, t, R - L, 28, 4, 0.9);
    page.drawLine({ start: { x: L + (R - L) * 0.62, y: top(t) }, end: { x: L + (R - L) * 0.62, y: top(t + 28) }, thickness: 0.9, color: INK });
    small("Candidate surname", L + 5, t + 10);
    small("Other names", L + (R - L) * 0.62 + 5, t + 10);
    t += 36;
  }
  // qualification at the left, centre / candidate number boxes at the right
  const qualification = toWinAnsi(s?.qualification ? `${s.qualification} practice paper` : "Practice paper");
  const qualificationAt = (sz: number) => wrapText(qualification, 168, (x) => c.brand.titleFont.widthOfTextAtSize(x, sz));
  let qs = 12;
  while (qs > 8.5 && qualificationAt(qs).length > 2) qs -= 0.5;
  qualificationAt(qs)
    .slice(0, 3)
    .forEach((l, i, all) => put(page, l, L + 2, t + 26 - (all.length - 1) * 8 + i * (qs + 2), qs, c.brand.titleFont));
  if (cf.candidateNumber || !custom) {
    small("Centre Number", L + 176, t + 4, 7.5);
    digitBoxes(page, L + 176, t + 9, 5, 17.5, 22);
    small("Candidate Number", L + 300, t + 4, 7.5);
    digitBoxes(page, L + 300, t + 9, 4, 17.5, 22);
  }
  t += 40;
  const title = data.paper.title || "Untitled paper";
  let size = 24;
  while (size > 12 && wOf(fonts.bold, title, size) > R - L - 20) size -= 1;
  roundBox(page, L, t, R - L, 38, 7, 1.2);
  put(page, truncateToWidth(toWinAnsi(title), R - L - 20, (x) => fonts.bold.widthOfTextAtSize(x, size)), L + 10, t + 26 + (24 - size) / 3, size, fonts.bold);
  t += 44;
  roundBox(page, L, t, R - L, 22, 4, 0.9);
  const dur = cf.duration || !custom ? formatDuration(data.paper.duration_minutes) : "";
  small(dur ? `Time: ${dur}` : c.date, L + 6, t + 14, 8.5);
  page.drawLine({ start: { x: L + (R - L) * 0.5, y: top(t) }, end: { x: L + (R - L) * 0.5, y: top(t + 22) }, thickness: 0.9, color: INK });
  small("Paper Reference", L + (R - L) * 0.5 + 6, t + 14, 8.5);
  if (s?.code) put(page, s.code, L + (R - L) * 0.5 + 6 + wOf(fonts.regular, "Paper Reference ", 8.5), t + 14, 10.5, fonts.bold);
  t += 28;
  roundBox(page, L, t, R - L, 58, 7, 1.2);
  put(page, (s?.subject ?? "Paper") + "", L + 10, t + 24, 17, fonts.bold);
  put(page, c.teacher ? "Teacher copy" : "Practice paper", L + 10, t + 42, 10, fonts.bold);
  t += 64;
  const needW = R - L - 70;
  roundBox(page, L, t, needW, 50, 6, 1.2);
  put(page, "You must have:", L + 7, t + 14, 8.5, fonts.bold);
  wrapText(toWinAnsi(c.text.need ?? "a pen"), needW - 14, (x) => fonts.regular.widthOfTextAtSize(x, 8)).slice(0, 3).forEach((l, i) => put(page, l, L + 7, t + 26 + i * 10, 8, fonts.regular));
  if (cf.totalMarks || !custom) {
    roundBox(page, L + needW + 6, t, R - L - needW - 6, 50, 6, 1.2);
    small("Total Marks", L + needW + 12, t + 11, 7);
  }
  teacherTag(c, 36);

  let y = 46 + 298 + 26;
  const head = (h: string) => {
    put(page, h, L, y, 10.5, fonts.bold);
    y += 14;
  };
  head("Instructions");
  y = bullets(c, c.text.instructions, y, 8.6, 11.3, 640, 12, L);
  y += 8;
  head("Information");
  y = bullets(c, c.text.information, y, 8.6, 11.3, 700, 12, L);
  if (c.text.advice.length > 0 && y < 690) {
    y += 8;
    head("Advice");
    bullets(c, c.text.advice, y, 8.6, 11.3, 740, 12, L);
  }
  practiceLine(c, L, 792);
  put(page, `This document has ${c.pages} pages.`, L, 770, 7.5, fonts.regular, GREY);
  if (c.pages > 1) {
    put(page, "Turn over", R - wOf(fonts.bold, "Turn over", 9) - 12, 770, 9, fonts.italic);
    page.drawSvgPath("M 0 0 L 7 4 L 0 8 Z", { x: R - 7, y: top(766) + 2, color: INK });
  }
  // The board's logo sits at the bottom right of these papers: so does our mark.
  drawBrandMark(c, { left: R - 230, right: R }, 802, "right", 0.7);
}

export function drawCover(page: PDFPage, input: CoverInput) {
  const cf = input.brand.custom ? input.brand.settings.cover : null;
  const text = coverText(input.data, { layout: input.layout, extra: cf?.extraInstructions, totalLine: cf ? cf.fields.totalMarks : true });
  const c: Ctx = { ...input, page, text, L: 50, R: A4.width - 50 };
  if (input.layout === "edexcel") drawEdexcel(c);
  else drawCambridge(c);
}
