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

export type QuestionBox = {
  segments: SegmentBox[];
  /** x of the question number on the original page. */
  numberX?: number | null;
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
};

export type QuestionLayout = { pages: number; placements: Placement[] };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function numberXOf(q: QuestionBox): number {
  const n = q.numberX;
  return typeof n === "number" && Number.isFinite(n) ? clamp(n, 24, 120) : DEFAULT_NUMBER_X;
}

/**
 * Flow question segments down A4 pages. A segment is never split; it moves to a new page when it
 * doesn't fit. Segments keep 100% scale and their original x unless they are wider than the room
 * right of the number (then they shrink to fit), or taller than a whole page (shrink to fit).
 */
export function layoutQuestions(questions: readonly QuestionBox[]): QuestionLayout {
  const placements: Placement[] = [];
  let page = 0;
  let cursor = CONTENT.top;
  let pageHasContent = false;

  questions.forEach((q, qi) => {
    const numberX = numberXOf(q);
    const minX = numberX + SPACING.numberRoom;
    const roomWidth = CONTENT.right - minX;

    q.segments.forEach((seg, si) => {
      const w = Math.max(1, seg.width);
      const h = Math.max(1, seg.height);
      const scale = Math.min(1, roomWidth / w, CONTENT.height / h);
      const dw = w * scale;
      const dh = h * scale;

      const gap = !pageHasContent ? 0 : si === 0 ? SPACING.question : SPACING.segment;
      if (pageHasContent && cursor - gap - dh < CONTENT.bottom) {
        page += 1;
        cursor = CONTENT.top;
        pageHasContent = false;
      }
      const top = cursor - (pageHasContent ? gap : 0);
      const preferred = typeof seg.x === "number" && Number.isFinite(seg.x) ? seg.x : minX + 6;
      const x = scale < 1 ? minX : clamp(preferred, minX, CONTENT.right - dw);
      const y = top - dh;
      const placement: Placement = { question: qi, segment: si, page, x, y, width: dw, height: dh, scale };
      if (si === 0) placement.number = { x: numberX, y: top - SPACING.firstBaseline * scale };
      placements.push(placement);
      cursor = y;
      pageHasContent = true;
    });
  });

  return { pages: placements.length === 0 ? 0 : page + 1, placements };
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
