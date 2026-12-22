/**
 * Page furniture of the question pages: the page number, footer, [Turn over, BLANK PAGE and the closing line.
 * Cambridge style: page number centred at the top, [Turn over bold at the right foot of right-hand pages.
 * Edexcel style: page number at the bottom left, "Turn over" at the bottom right.
 * Pure helpers are unit-tested; the draw functions only place text. A template's own header and footer (branding.ts)
 * replace the default furniture but keep Turn over, BLANK PAGE and the closing line.
 */
import { rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { PAPAWIZ_PINK, type PaperLayout } from "./cover";
import { A4, CONTENT, MARGIN } from "./layout";
import { toWinAnsi, truncateToWidth } from "./text";

const INK = rgb(0, 0, 0);
const GREY = rgb(0.4, 0.4, 0.42);

/** Height reserved for the closing line. */
export const END_ROW = 34;

/** Pages of a double-sided paper: an odd count gets one blank page so the last sheet is full. Only exams, only the student copy. */
export function needsBlankPage(
  totalPages: number,
  opts: { exam: boolean; student: boolean },
): boolean {
  if (!opts.exam || !opts.student) return false;
  return totalPages % 2 === 1;
}

/** [Turn over: on right-hand (odd) pages that are not the last one. Only exam papers. */
export function showsTurnOver(
  pageNumber: number,
  total: number,
  exam: boolean,
  nextIsBlank = false,
): boolean {
  return exam && pageNumber % 2 === 1 && pageNumber < total && !nextIsBlank;
}

export type FrameFonts = {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  number: PDFFont;
};

export type FrameInput = {
  fonts: FrameFonts;
  layout: PaperLayout;
  title: string;
  /** 0-based page index and page count of the whole document. */
  index: number;
  total: number;
  exam: boolean;
  /** Free plan: "made free with <host>" replaces the credit. */
  platform: boolean;
  siteHost: string;
  /** "Teacher copy" and the like, shown small at the top left. */
  copyLabel: string | null;
  /** The template draws its own header and footer: only the exam furniture is added. */
  customChrome: boolean;
  /** A worksheet's first page draws its own header: no page number at the top. */
  hideTopNumber?: boolean;
  /** The next page is the blank one at the end: the paper has ended, so no Turn over. */
  nextIsBlank?: boolean;
};

const put = (
  page: PDFPage,
  s: string,
  x: number,
  y: number,
  size: number,
  font: PDFFont,
  color = GREY,
) => {
  const safe = toWinAnsi(s);
  if (safe) page.drawText(safe, { x, y, size, font, color });
};

/** Page number, footer and [Turn over of one non-cover page. */
export function drawFrame(page: PDFPage, f: FrameInput) {
  const { fonts } = f;
  const n = f.index + 1;
  const footY = 26;
  const w = (font: PDFFont, s: string, size: number) =>
    font.widthOfTextAtSize(toWinAnsi(s), size);

  if (showsTurnOver(n, f.total, f.exam, f.nextIsBlank)) {
    if (f.layout === "edexcel") {
      const label = "Turn over";
      put(
        page,
        label,
        CONTENT.right - w(fonts.italic, label, 9) - 12,
        40,
        9,
        fonts.italic,
        INK,
      );
      page.drawSvgPath("M 0 0 L 7 4 L 0 8 Z", {
        x: CONTENT.right - 7,
        y: 40 + 7,
        color: INK,
      });
    } else {
      put(
        page,
        "[Turn over",
        CONTENT.right - w(fonts.bold, "[Turn over", 9),
        40,
        9,
        fonts.bold,
        INK,
      );
    }
  }
  if (f.customChrome) return;

  const credit = f.platform
    ? `made free with ${f.siteHost}`
    : "practice paper made with PapaWiz";
  if (f.layout === "cambridge") {
    if (!f.hideTopNumber) {
      const num = String(n);
      put(
        page,
        num,
        A4.width / 2 - w(fonts.number, num, 10.5) / 2,
        A4.height - MARGIN.top + 22,
        10.5,
        fonts.number,
        INK,
      );
    }
  } else {
    put(page, String(n), CONTENT.left, footY, 8.5, fonts.bold, INK);
  }
  if (f.copyLabel)
    put(
      page,
      f.copyLabel.toUpperCase(),
      CONTENT.right - w(fonts.bold, f.copyLabel.toUpperCase(), 7),
      A4.height - MARGIN.top + 22,
      7,
      fonts.bold,
    );

  const left = f.layout === "edexcel" ? CONTENT.left + 18 : CONTENT.left;
  put(page, credit, left, footY, 6.8, f.platform ? fonts.bold : fonts.regular);
  const pageLabel =
    f.layout === "cambridge" ? `page ${n} of ${f.total}` : `${f.total} pages`;
  const rightW = w(fonts.regular, pageLabel, 6.8);
  put(page, pageLabel, CONTENT.right - rightW, footY, 6.8, fonts.regular);
  const room =
    CONTENT.right - rightW - (left + w(fonts.regular, credit, 6.8)) - 28;
  const t = truncateToWidth(toWinAnsi(f.title), Math.max(0, room), (s) =>
    fonts.regular.widthOfTextAtSize(s, 6.8),
  );
  if (t && room > 40)
    put(
      page,
      t,
      left + w(fonts.regular, credit, 6.8) + 14,
      footY,
      6.8,
      fonts.regular,
    );
}

/** A page left blank for double-sided printing. */
export function drawBlankPage(page: PDFPage, fonts: FrameFonts) {
  const s = "BLANK PAGE";
  put(
    page,
    s,
    A4.width / 2 - fonts.bold.widthOfTextAtSize(s, 12) / 2,
    A4.height / 2,
    12,
    fonts.bold,
    INK,
  );
}

/** "end of paper. nice work." under a short accent rule. `y` is the bottom edge of the row. */
export function drawEnd(
  page: PDFPage,
  fonts: FrameFonts,
  y: number,
  accent: ReturnType<typeof rgb> | null,
  label: string,
) {
  const cx = (CONTENT.left + CONTENT.right) / 2;
  page.drawLine({
    start: { x: cx - 18, y: y + END_ROW - 6 },
    end: { x: cx + 18, y: y + END_ROW - 6 },
    thickness: 2,
    color: accent ?? PAPAWIZ_PINK,
  });
  const s = `${label} nice work.`;
  put(
    page,
    s,
    cx - fonts.italic.widthOfTextAtSize(toWinAnsi(s), 9) / 2,
    y + END_ROW - 22,
    9,
    fonts.italic,
    INK,
  );
}
