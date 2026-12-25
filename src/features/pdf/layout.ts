/**
 * Page layout maths for the paper PDF. Pure and unit-tested; the renderer only draws.
 * Units are PDF points, origin bottom-left (pdf-lib's convention).
 */

export const A4 = { width: 595.28, height: 841.89 } as const;

/** Margins of question pages. The header sits in the top margin, the footer in the bottom one. */
export const MARGIN = { top: 56, bottom: 52, left: 42, right: 36 } as const;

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
  question: 24,
  /** Gap between two multiple-choice questions (real MCQ papers pack them). */
  questionTight: 12,
  /** Gap between two segments of the same question. */
  segment: 4,
  /** Room kept for the printed question number, right of its x position. */
  numberRoom: 16,
  /** Height of the marks-badge row above a re-marked question. */
  badge: 12,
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

export type QuestionLayout = {
  pages: number;
  placements: Placement[];
  rowPlacements: RowPlacement[];
  /** Where the closing line goes (bottom edge), when `endRow` was asked for. */
  end?: { page: number; y: number };
};

export type LayoutOptions = {
  /** Top of the content on page 0 when a header (worksheet, mark scheme) sits above it. */
  firstPageTop?: number;
  /** Move a whole question to the next page when it fits on one page but not in the room left. */
  keepTogether?: boolean;
  /**
   * With keepTogether: when at least this much room is left and the question is in pieces, start it here and let it
   * run on rather than leave the room empty.
   */
  splitIfRoom?: number;
  /** Gap between two questions (default SPACING.question). */
  gap?: number;
  /** Spread the room left at the foot of a full page over its question gaps, at most this many points per gap. 0 / absent: off. */
  spread?: number;
  /** Height of a closing line ("end of paper") placed after the last question; left out when the last page has no room for it. */
  endRow?: number;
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
  const gapQ = options.gap ?? SPACING.question;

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
      const need = gapQ + badgeH + scaled.reduce((a, s) => a + s.dh, 0) + (scaled.length - 1) * SPACING.segment;
      const room = cursor - gapQ - CONTENT.bottom;
      const runOn = options.splitIfRoom !== undefined && room >= options.splitIfRoom && scaled.length > 1 && badgeH + scaled[0]!.dh <= room;
      if (need - gapQ <= CONTENT.height && cursor - need < CONTENT.bottom && !runOn) newPage();
    }

    q.segments.forEach((seg, si) => {
      const { scale, dw, dh } = scaled[si]!;
      const extra = si === 0 ? badgeH : 0;
      const gap = !pageHasContent ? 0 : si === 0 ? gapQ : SPACING.segment;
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
      if (ri === 0) cursor -= pageHasContent ? (q.segments.length > 0 ? SPACING.block : gapQ) : 0;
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

  let end: QuestionLayout["end"];
  if (options.endRow && (used || hasHeader)) {
    // It never opens a page of its own: closer to the last question if need be, or else left out.
    const gap = pageHasContent ? Math.min(gapQ * 0.75, cursor - options.endRow - CONTENT.bottom) : 0;
    if (gap >= 0) {
      cursor -= gap + options.endRow;
      end = { page, y: cursor };
    }
  }

  const pages = used || hasHeader ? page + 1 : 0;
  if (options.spread && options.spread > 0) spreadPages(placements, rowPlacements, pages - 1, options.spread);
  return { pages, placements, rowPlacements, ...(end ? { end } : {}) };
}

/** Moves later questions of a full page down a little each, so its spare room becomes even gaps (the last page is left alone). */
function spreadPages(placements: Placement[], rows: RowPlacement[], lastPage: number, max: number) {
  const byPage = new Map<number, { order: number[]; low: number }>();
  const note = (page: number, q: number, y: number) => {
    const e = byPage.get(page) ?? { order: [], low: Infinity };
    if (!e.order.includes(q)) e.order.push(q);
    e.low = Math.min(e.low, y);
    byPage.set(page, e);
  };
  placements.forEach((p) => note(p.page, p.question, p.y));
  rows.forEach((r) => note(r.page, r.question, r.y));
  // Rows may belong to an earlier question than the pictures noted first (its table ran on to this page).
  for (const e of byPage.values()) e.order.sort((a, b) => a - b);
  for (const [page, e] of byPage) {
    if (page >= lastPage || e.order.length < 2) continue;
    const extra = Math.min(max, Math.max(0, e.low - CONTENT.bottom - 4) / (e.order.length - 1));
    if (extra < 1) continue;
    const shift = (q: number) => e.order.indexOf(q) * extra;
    for (const p of placements) {
      if (p.page !== page) continue;
      const d = shift(p.question);
      p.y -= d;
      if (p.number) p.number.y -= d;
      if (p.badge) p.badge.y -= d;
    }
    for (const r of rows) if (r.page === page) r.y -= shift(r.question);
  }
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
export function centredRotatedText(textWidth: number, capHeight: number, angleDeg: number, page: { width: number; height: number } = A4) {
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
