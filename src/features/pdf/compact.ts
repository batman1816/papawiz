/**
 * Which horizontal bands of a crop picture to print.
 *  - meta.trim (written by tools/ingest/edx_trim.py) removes the board's "(Total for Question N is X marks)"
 *    line, on every paper.
 *  - On worksheets only, tall working space and long runs of answer lines are shortened. Only bands that are
 *    empty paper or bare answer lines are ever removed; a picture that can't be read is printed whole.
 * All distances are points, measured down from the top of the crop page.
 */
import type { Row } from "./g4";

export type Slice = { from: number; to: number };

/** Working space left where there was more (about 3 cm). */
const MAX_BLANK = 84;
/** Answer lines kept of a long run: half of them, between these two. */
const MIN_LINES = 3;
const MAX_LINES = 8;
/** A rule thinner than this is a line, not text. */
const RULE_HEIGHT = 3.6;
/** Lines of one answer space are never further apart than this. */
const LINE_GAP = 48;
/** ... nor closer than this (closer lines are part of a drawing). */
const MIN_LINE_GAP = 9;
/** White kept above what follows a removed band. */
const KEEP_EDGE = 6;

type Band = { top: number; bottom: number; minX: number; maxX: number; ink: number; runs: number };

export type Analysis = {
  slices: Slice[];
  /** Answer lines that remain. */
  lines: number;
  /** Nothing but blank paper and answer lines. */
  onlySpace: boolean;
};

/** Columns of a vertical rule in the right margin (the "leave blank" column of older Edexcel papers). */
function marginRule(rows: Row[], width: number): number {
  const from = Math.floor(width * 0.82);
  const count = new Map<number, number>();
  for (const r of rows) {
    for (let i = 0; i < r.length; i += 2) {
      if (r[i]! >= from && r[i + 1]! - r[i]! <= 8) count.set(r[i]!, (count.get(r[i]!) ?? 0) + 1);
    }
  }
  let edge = width;
  for (const [x, n] of count) if (n > rows.length * 0.85 && x < edge) edge = x;
  return edge;
}

function bandsOf(rows: Row[], width: number): Band[] {
  const edge = marginRule(rows, width) - 3;
  const bands: Band[] = [];
  let band: Band | null = null;
  rows.forEach((r, y) => {
    let minX = width;
    let maxX = 0;
    let ink = 0;
    let runs = 0;
    for (let i = 0; i < r.length; i += 2) {
      if (r[i]! >= edge) continue;
      minX = Math.min(minX, r[i]!);
      maxX = Math.max(maxX, r[i + 1]!);
      ink += r[i + 1]! - r[i]!;
      runs++;
    }
    if (!runs) {
      band = null;
      return;
    }
    if (!band) bands.push((band = { top: y, bottom: y, minX, maxX, ink: 0, runs: 0 }));
    band.bottom = y + 1;
    band.minX = Math.min(band.minX, minX);
    band.maxX = Math.max(band.maxX, maxX);
    band.ink = Math.max(band.ink, ink);
    band.runs = Math.max(band.runs, runs);
  });
  return bands;
}

/**
 * @param rows black runs of the picture, top row first
 * @param pxPerPt picture pixels per point
 */
export function compactSlices(rows: Row[], width: number, pxPerPt: number, height = rows.length / pxPerPt): Analysis {
  const bands = bandsOf(rows, width).map((b) => {
    const top = b.top / pxPerPt;
    const bottom = b.bottom / pxPerPt;
    const thin = bottom - top <= RULE_HEIGHT && b.maxX - b.minX >= width * 0.5;
    const dotted = thin && b.runs >= 25;
    const rule = dotted || (thin && b.ink >= width * 0.5);
    return { top, bottom, rule, dotted, right: !thin && b.maxX >= width * 0.85 && bottom - top <= 22 };
  });

  // Runs of evenly ruled lines with nothing between them.
  const answerLine = bands.map((b) => b.dotted);
  const cuts: Slice[] = [];
  let lines = 0;
  for (let i = 0; i < bands.length; ) {
    let j = i;
    const spaced = (gap: number) => gap >= MIN_LINE_GAP && gap <= LINE_GAP;
    while (bands[j]!.rule && bands[j + 1]?.rule && spaced(bands[j + 1]!.top - bands[j]!.bottom)) j++;
    if (bands[i]!.rule) {
      const n = j - i + 1;
      let keep = n;
      if (n >= 3) for (let k = i; k <= j; k++) answerLine[k] = true;
      if (n >= 4) {
        keep = Math.max(MIN_LINES, Math.min(MAX_LINES, Math.ceil(n / 2)));
        if (keep < n) cuts.push({ from: bands[i + keep - 1]!.bottom + 1, to: bands[j]!.bottom + 1 });
      }
      if (answerLine[i]) lines += keep;
    }
    i = j + 1;
  }

  // Tall empty space, but only where it is plainly room to write: before answer lines, before a line that
  // reaches the right margin (marks, "x = ....  (3)") or at the end. Gaps inside diagrams stay as they are.
  let previous = 0;
  for (let i = 0; i <= bands.length; i++) {
    const next = bands[i];
    const top = next ? next.top : height;
    const space = !next || answerLine[i] || next.right;
    if (space && top - previous > MAX_BLANK) cuts.push({ from: previous + MAX_BLANK - KEEP_EDGE, to: top - KEEP_EDGE });
    if (next) previous = next.bottom;
  }

  return { slices: without({ from: 0, to: height }, cuts), lines, onlySpace: bands.every((_, i) => answerLine[i]) };
}

/** `whole` with the cuts taken out. */
export function without(whole: Slice, cuts: Slice[]): Slice[] {
  const out: Slice[] = [];
  let at = whole.from;
  for (const c of [...cuts].sort((a, b) => a.from - b.from)) {
    if (c.from > at) out.push({ from: at, to: Math.min(c.from, whole.to) });
    at = Math.max(at, c.to);
  }
  if (whole.to > at) out.push({ from: at, to: whole.to });
  return out.filter((s) => s.to - s.from > 0.5);
}

export const sliceHeight = (slices: Slice[]) => slices.reduce((a, s) => a + s.to - s.from, 0);

export type Trim = { bottom?: number; right?: number };

/** meta.trim of one segment. Stored JSON, so anything odd counts as "no trim". */
export function trimOf(meta: unknown, segment: number): Trim {
  const trim = (meta as { trim?: { v?: unknown; segments?: unknown } } | null | undefined)?.trim;
  if (!trim || trim.v !== 1 || !Array.isArray(trim.segments)) return {};
  const t = trim.segments[segment] as { bottom?: unknown; right?: unknown } | null | undefined;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  return { bottom: num(t?.bottom), right: num(t?.right) };
}
