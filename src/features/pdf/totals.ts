/**
 * Finds the "(Total for Question N = x marks)" line Edexcel prints under a question, in the crop picture
 * itself, so it can be left out of our papers (we print our own numbers and marks). Deliberately narrow:
 * the line must start with exactly the board's printed "(Total" or "TOTAL", stand alone on its row, and be
 * at the foot of the picture. Anything else and the picture stays whole.
 */
import { bandsOf, marginRule, type Band } from "./compact";
import type { Row } from "./g4";
import { TOTAL_TEMPLATES } from "./total-templates";

const TEMPLATE_WIDTH = 96;
/** Share of ink pixels two pictures of the same letters have in common, at least. */
const MATCH = 0.72;
/** At most this much (about 3 cm) may be printed under the line: next question's heading, "rough working". */
const TAIL = 300;
/** White kept below the last thing printed above the line. */
const ABOVE = 10;

export type Bitmap = Uint8Array[];

export function loadTemplate({ height, bits }: { height: number; bits: string }): Bitmap {
  const bytes = Uint8Array.from(atob(bits), (c) => c.charCodeAt(0));
  return Array.from({ length: height }, (_, y) => Uint8Array.from({ length: TEMPLATE_WIDTH }, (_, x) => (bytes[y * (TEMPLATE_WIDTH >> 3) + (x >> 3)]! >> (7 - (x & 7))) & 1));
}

let templates: Bitmap[] | null = null;
const loadTemplates = (): Bitmap[] => (templates ??= TOTAL_TEMPLATES.map(loadTemplate));

/** The pixels of `rows[top..bottom)` from column `x`, TEMPLATE_WIDTH wide. */
export function cut(rows: Row[], top: number, bottom: number, x: number): Bitmap {
  return rows.slice(top, bottom).map((r) => {
    const out = new Uint8Array(TEMPLATE_WIDTH);
    for (let i = 0; i < r.length; i += 2) {
      const to = Math.min(TEMPLATE_WIDTH, r[i + 1]! - x);
      if (to > 0) out.fill(1, Math.max(0, r[i]! - x), to);
    }
    return out;
  });
}

/** Overlap of two bitmaps (shared ink over all ink) at the best small offset. */
export function likeness(a: Bitmap, b: Bitmap): number {
  let best = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      let both = 0;
      let either = 0;
      for (let y = -2; y < Math.max(a.length, b.length) + 2; y++) {
        const ra = a[y];
        const rb = b[y + dy];
        if (!ra && !rb) continue;
        for (let x = 0; x < TEMPLATE_WIDTH; x++) {
          const p = ra?.[x] ?? 0;
          const q = rb?.[x + dx] ?? 0;
          both += p & q;
          either += p | q;
        }
      }
      if (either) best = Math.max(best, both / either);
    }
  }
  return best;
}

export type TotalCut = {
  /** Keep the picture above this pixel row. */
  bottom: number;
  /** Keep it left of this column: the "leave blank" margin of older papers. */
  right: number;
};

/** @param rows black runs of the picture, top row first. Null: no total line, leave the picture alone. */
export function findTotalLine(picture: Row[], width: number): TotalCut | null {
  const edge = marginRule(picture, width);
  // Solid rules are taken out first: one often touches the letters above it and would hide the line.
  const rows = picture.map((r) => (r.length === 2 && r[1]! - r[0]! >= width * 0.5 ? [] : r));
  const bands = bandsOf(rows, width);
  const isRule = (b: Band) => b.maxX - b.minX >= width * 0.5 && b.bottom - b.top <= 30 && b.runs <= 2;
  const isTotal = (b: Band) => {
    const height = b.bottom - b.top;
    const across = b.maxX - b.minX;
    // Right-aligned on its own: starts well into the page and is as wide as such a line.
    if (height < 24 || height > 46 || b.minX < width * 0.3 || across < 250 || across > 900) return false;
    const letters = cut(rows, b.top, b.bottom, b.minX);
    return loadTemplates().some((t) => Math.abs(t.length - height) <= 3 && likeness(letters, t) >= MATCH);
  };

  let first = -1;
  for (let i = bands.length - 1; i >= 0; i--) {
    // Far from the foot only plain rules may lie under the line.
    if (rows.length - bands[i]!.bottom > TAIL && !bands.slice(i + 1).every(isRule)) break;
    if (isTotal(bands[i]!)) {
      first = i;
      break;
    }
  }
  if (first < 0) return null;
  // "TOTAL FOR SECTION" sits under the question's own total: take both.
  for (let i = first - 1; i >= 0 && i >= first - 3; i--) if (isTotal(bands[i]!)) first = i;

  const above = bands[first - 1];
  // Words under the line (the next heading, "rough working") go with it, but only when the question is above it:
  // a picture that merely begins with such a line stays whole.
  const tail = bands.slice(first + 1).filter((b) => !isRule(b) && !isTotal(b));
  if (tail.length > 0 && !above) return null;
  const top = bands[first]!.top;
  return { bottom: Math.max(above ? above.bottom : 0, top - ABOVE), right: edge < width ? edge - 6 : width };
}
