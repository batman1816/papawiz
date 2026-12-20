/**
 * Page layout maths for the paper PDF. Pure and unit-tested; the renderer only draws.
 * Units are PDF points, origin bottom-left (pdf-lib's convention).
 */

export const A4 = { width: 595.28, height: 841.89 } as const;

/** Margins of question pages. The header sits in the top margin, the footer in the bottom one. */
export const MARGIN = { top: 46, bottom: 42, left: 42, right: 36 } as const;

export const CONTENT = {
  top: A4.height - MARGIN.top,
  bottom: MARGIN.bottom,
  left: MARGIN.left,
  right: A4.width - MARGIN.right,
  width: A4.width - MARGIN.left - MARGIN.right,
  height: A4.height - MARGIN.top - MARGIN.bottom,
} as const;

export const SPACING = {
  /** Gap between two questions. */
  question: 16,
  /** Gap between two segments of the same question. */
  segment: 4,
  /** Room kept for the printed question number, right of its x position. */
  numberRoom: 16,
  /** Height of the marks-badge row above a re-marked question. */
  badge: 14,
  /** Gap between a question's crop and its answer block. */
  block: 8,
  /** Height of the "continued" line when an answer block runs onto a new page. */
  continued: 16,
  /** Crops start just above their first line of ink; this puts our number on that baseline. */
  firstBaseline: 11.5,
} as const;

/** Default x of the question number when the asset doesn't say (Cambridge prints it at 49.6). */
export const DEFAULT_NUMBER_X = 49.6;

export type SegmentBox = {
  width: number;
  height: number;
  /** x of the crop's left edge on the original page, if known. */
  x?: number | null;
};

/** One line of a text block that follows a question (teacher answers, mark schemes). */
export type FlowRow = {
  height: number;
  /** Keep this row on the same page as the next one (headings). */
  keepNext?: boolean;
};

export type QuestionBox = {
  segments: SegmentBox[];
  /** x of the question number on the original page. */
  numberX?: number | null;
  /** Reserve a row above the question for a marks badge. */
  badge?: boolean;
  /** Text rows placed under the segments; they may continue over pages. */
  rows?: readonly FlowRow[];
};

export type Placement = {
  question: number;
  segment: number;
  /** 0-based index among question pages. */
  page: number;
  x: number;
  /** Bottom edge. */
  y: number;
  width: number;
  height: number;
  scale: number;
  /** Where to print the question number (first segment only). */
  number?: { x: number; y: number };
  /** The badge row above the first segment (bottom edge and height). */
  badge?: { y: number; height: number };
};

export type RowPlacement = {
  question: number;
  /** Index into the question's rows; -1 is the "continued" line repeated on a new page. */
  row: number;
  page: number;
  /** Bottom edge. */
  y: number;
  height: number;
};

export type QuestionLayout = { pages: number; placements: Placement[]; rowPlacements: RowPlacement[] };

export type LayoutOptions = {
  /** Top of the content on page 0 when a header (worksheet, mark scheme) sits above it. */
  firstPageTop?: number;
  /** Move a whole question to the next page when it fits on one page but not in the room left. */
  keepTogether?: boolean;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function numberXOf(q: QuestionBox): number {
  const n = q.numberX;
  return typeof n === "number" && Number.isFinite(n) ? clamp(n, 24, 120) : DEFAULT_NUMBER_X;
}

/**
 * Flow question segments (and any text rows after them) down A4 pages. A segment is never split;
 * it moves to a new page when it doesn't fit. Segments keep 100% scale and their original x
 * unless they are wider than the room right of the number (then they shrink to fit), or taller
 * than a whole page (shrink to fit). Text rows split between rows, never inside one.
 */
export function layoutQuestions(questions: readonly QuestionBox[], options: LayoutOptions = {}): QuestionLayout {
  const placements: Placement[] = [];
  const rowPlacements: RowPlacement[] = [];
  let page = 0;
  const hasHeader = typeof options.firstPageTop === "number";
  let cursor = hasHeader ? options.firstPageTop! : CONTENT.top;
  // A header above the first question counts as content: the first question must fit under it.
  let pageHasContent = hasHeader;
  let used = false;

  const newPage = () => {
    page += 1;
    cursor = CONTENT.top;
    pageHasContent = false;
  };

  questions.forEach((q, qi) => {
    const numberX = numberXOf(q);
    const minX = numberX + SPACING.numberRoom;
    const roomWidth = CONTENT.right - minX;
    const badgeH = q.badge ? SPACING.badge : 0;

    const scaled = q.segments.map((seg) => {
      const w = Math.max(1, seg.width);
      const h = Math.max(1, seg.height);
      const scale = Math.min(1, roomWidth / w, (CONTENT.height - badgeH) / h);
      return { scale, dw: w * scale, dh: h * scale };
    });

    if (options.keepTogether && pageHasContent && scaled.length > 0) {
      const need = SPACING.question + badgeH + scaled.reduce((a, s) => a + s.dh, 0) + (scaled.length - 1) * SPACING.segment;
      if (need - SPACING.question <= CONTENT.height && cursor - need < CONTENT.bottom) newPage();
    }

    q.segments.forEach((seg, si) => {
      const { scale, dw, dh } = scaled[si]!;
      const extra = si === 0 ? badgeH : 0;
      const gap = !pageHasContent ? 0 : si === 0 ? SPACING.question : SPACING.segment;
      if (pageHasContent && cursor - gap - extra - dh < CONTENT.bottom) newPage();
      const top = cursor - (pageHasContent ? gap : 0);
      const imageTop = top - extra;
      const preferred = typeof seg.x === "number" && Number.isFinite(seg.x) ? seg.x : minX + 6;
      const x = scale < 1 ? minX : clamp(preferred, minX, CONTENT.right - dw);
      const y = imageTop - dh;
      const placement: Placement = { question: qi, segment: si, page, x, y, width: dw, height: dh, scale };
      if (si === 0) {
        placement.number = { x: numberX, y: imageTop - SPACING.firstBaseline * scale };
        if (extra > 0) placement.badge = { y: top - extra, height: extra };
      }
      placements.push(placement);
      cursor = y;
      pageHasContent = true;
      used = true;
    });

    const rows = q.rows ?? [];
    rows.forEach((row, ri) => {
      let chain = row.height;
      for (let j = ri; rows[j]?.keepNext && j + 1 < rows.length && j - ri < 3; j++) chain += rows[j + 1]!.height;
      if (ri === 0) cursor -= pageHasContent ? (q.segments.length > 0 ? SPACING.block : SPACING.question) : 0;
      if (cursor - chain < CONTENT.bottom && pageHasContent) {
        newPage();
        if (ri > 0) {
          cursor -= SPACING.continued;
          rowPlacements.push({ question: qi, row: -1, page, y: cursor, height: SPACING.continued });
        }
      }
      cursor -= row.height;
      rowPlacements.push({ question: qi, row: ri, page, y: cursor, height: row.height });
      pageHasContent = true;
      used = true;
    });
  });

  return { pages: used || hasHeader ? page + 1 : 0, placements, rowPlacements };
}

/** Cells of an answer grid (e.g. multiple-choice keys), row by row from the top-left. */
export function gridCells(count: number, columns: number, cell: { width: number; height: number }, origin: { x: number; top: number }) {
  const cols = Math.max(1, Math.floor(columns));
  const out: Array<{ index: number; x: number; y: number; width: number; height: number }> = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    out.push({
      index: i,
      x: origin.x + col * cell.width,
      y: origin.top - (row + 1) * cell.height,
      width: cell.width,
      height: cell.height,
    });
  }
  return out;
}

/** Rows a grid of `count` cells needs. */
export function gridRows(count: number, columns: number): number {
  return Math.ceil(count / Math.max(1, Math.floor(columns)));
}

/**
 * Start point for text rotated by `angleDeg` around its start so that the text's centre lands on
 * the page centre (pdf-lib rotates text about its (x, y) baseline origin).
 */
export function centredRotatedText(textWidth: number, capHeight: number, angleDeg: number, page = A4) {
  const a = (angleDeg * Math.PI) / 180;
  const cx = page.width / 2;
  const cy = page.height / 2;
  return {
    x: cx - (textWidth / 2) * Math.cos(a) + (capHeight / 2) * Math.sin(a),
    y: cy - (textWidth / 2) * Math.sin(a) - (capHeight / 2) * Math.cos(a),
  };
}

/** "1 hour 30 minutes", "45 minutes", "2 hours". */
export function formatDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hs = h > 0 ? `${h} hour${h === 1 ? "" : "s"}` : "";
  const ms = m > 0 ? `${m} minute${m === 1 ? "" : "s"}` : "";
  return [hs, ms].filter(Boolean).join(" ");
}
