import type { DemoQ } from "../demoBank";

/**
 * Layout numbers for the A4 preview, in `em` of the sheet's own font size.
 * The sheet scales with its container (font-size in cqw), so at desktop sizes
 * one em-based estimate holds for every width. On narrow screens text wraps more
 * and a page simply grows taller than A4 instead of clipping.
 */
export const SHEET = {
  /** Body text line height. */
  line: 1.45,
  /** Height of one dotted answer line. */
  answerLine: 1.9,
  /** Rough characters per text line at the design width. */
  charsPerLine: 74,
  /** Usable height on a page between padding and footer. */
  pageBody: 55,
  /** Height the page-1 header block takes. */
  firstPageHeader: 17,
} as const;

/** How many dotted answer lines a part gets for its marks. */
export function answerLines(marks: number) {
  return marks <= 1 ? 1 : marks === 2 ? 2 : 3;
}

const textLines = (s: string) => (s ? Math.max(1, Math.ceil(s.length / SHEET.charsPerLine)) : 0);

/** Estimated height of a question block in em. */
export function questionHeight(q: DemoQ) {
  const gap = 1.6;
  let h = gap + textLines(q.text) * SHEET.line;
  if (q.parts) for (const p of q.parts) h += 0.6 + textLines(p.text) * SHEET.line + answerLines(p.marks) * SHEET.answerLine;
  else h += 0.4 + answerLines(q.marks) * SHEET.answerLine;
  return h;
}

/**
 * Splits questions into A4 pages. Questions never break across pages (as on a
 * real paper); a question taller than a page still gets its own page.
 */
export function paginate(questions: DemoQ[]): DemoQ[][] {
  const pages: DemoQ[][] = [[]];
  let room = SHEET.pageBody - SHEET.firstPageHeader;
  for (const q of questions) {
    const h = questionHeight(q);
    const page = pages[pages.length - 1]!;
    if (h > room && page.length > 0) {
      pages.push([q]);
      room = SHEET.pageBody - h;
    } else {
      page.push(q);
      room -= h;
    }
  }
  return pages;
}
