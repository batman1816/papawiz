/**
 * What Cambridge prints around its questions and we leave off our papers, found in the crop picture itself:
 *  - the barcode strip of newer papers and the page header beside it (digits, page number, black corner marks),
 *  - the black scanner marks and the copyright rule with its small print at the foot of a page,
 *  - the "[Total: N]" line (we print our own marks).
 * Every shape is matched narrowly (see each test below) and only at the very top or foot of a picture. Whatever is not
 * recognised stays: a stray mark is better than a lost line of the question.
 * All distances are picture pixels at 250 dpi, the resolution tools/ingest/crop.py always uses.
 */
import { bandsOf, type Band } from "./compact";
import type { Row } from "./g4";
import { CAMBRIDGE_TOTAL_TEMPLATE } from "./total-templates";
import { cut, likeness, loadTemplate, type Bitmap } from "./totals";

/** The barcode ends within this much of the top of the picture (a whole page header is about 140 tall). */
const HEADER = 220;
/** White kept around what stays. */
const EDGE = 9;
/** The copyright rule is always this wide (496 pt). */
const COPYRIGHT_RULE = 1723;

export type Trim = {
  /** Keep rows `top` to `bottom`. Equal when nothing but furniture is on the page. */
  top: number;
  bottom: number;
  /** Ink columns of what is kept. */
  minX: number;
  maxX: number;
};

/**
 * Last row of a barcode near the top, or -1. A barcode row is a tight cluster of 40 or more bars that are half ink,
 * and the very same bars come back in at least 12 rows running. Graph paper repeats its rows too, but is mostly white;
 * text is as dark, but no two of its rows are alike.
 */
function barcodeEnd(rows: Row[]): number {
  let previous = "";
  let same = 0;
  let end = -1;
  for (let y = 0; y < Math.min(rows.length, HEADER); y++) {
    const bars = barCluster(rows[y]!);
    if (bars && bars === previous) {
      if (++same >= 12) end = y + 1;
    } else same = bars ? 1 : 0;
    previous = bars;
  }
  return end;
}

function barCluster(row: Row): string {
  for (let i = 0; i < row.length; ) {
    let j = i;
    let ink = row[i + 1]! - row[i]!;
    while (j + 2 < row.length && row[j + 2]! - row[j + 1]! <= 30) {
      j += 2;
      ink += row[j + 1]! - row[j]!;
    }
    const across = row[j + 1]! - row[i]!;
    if ((j - i) / 2 + 1 >= 40 && ink > across * 0.35 && ink < across * 0.75) return row.slice(i, j + 2).join();
    i = j + 2;
  }
  return "";
}

const isSolid = (b: Band, rows: Row[]) => rows.slice(b.top, b.bottom).every((r) => r.length === 2 && r[0] === b.minX && r[1] === b.maxX);
const atEdge = (b: Band, width: number) => b.minX <= 30 || b.maxX >= width - 30;

/** The visible slice of a black corner mark: one solid upright box, 10 wide, at the left or right edge. */
function isMark(b: Band, rows: Row[], width: number): boolean {
  const w = b.maxX - b.minX;
  const h = b.bottom - b.top;
  return b.runs === 1 && w >= 8 && w <= 12 && h >= 10 && h <= 70 && atEdge(b, width) && isSolid(b, rows);
}

function isCopyrightRule(b: Band, before: Band | undefined): boolean {
  const w = b.maxX - b.minX;
  // The white above it tells it from the bottom edge of a box.
  return b.runs === 1 && b.ink === w && Math.abs(w - COPYRIGHT_RULE) <= 2 && b.bottom - b.top <= 6 && (!before || b.top - before.bottom >= 8);
}

/** Lines of small print right under the copyright rule: lower than any line of a question. */
const isSmallPrint = (under: Band[], rule: Band) =>
  under.length <= 4 && under.every((b, i) => b.bottom - b.top <= 30 && b.top - (under[i - 1] ?? rule).bottom <= 40 && (i === under.length - 1 || b.runs >= 100)) && (under[0]?.runs ?? 200) >= 100;

let total: Bitmap | null = null;
/** "[Total: N]" alone on its line at the right. */
function isTotal(b: Band, rows: Row[], width: number): boolean {
  const h = b.bottom - b.top;
  const w = b.maxX - b.minX;
  if (h < 33 || h > 37 || w < 125 || w > 190 || b.maxX < width * 0.8) return false;
  return likeness(cut(rows, b.top, b.bottom, b.minX), (total ??= loadTemplate(CAMBRIDGE_TOTAL_TEMPLATE))) >= 0.8;
}

/** The part of a Cambridge page picture to print; null when there is nothing to take off. */
export function trimFurniture(picture: Row[], width: number): Trim | null {
  let header = barcodeEnd(picture);
  let rows = header < 0 ? picture : picture.map((r, y) => (y < header ? [] : r));
  let bands = bandsOf(rows, width);
  // The rest of a corner mark may hang just below the barcode. Anything else that touches it could be the question.
  if (header >= 0 && bands[0]?.top === header) {
    if (isSolid(bands[0], rows) && atEdge(bands[0], width)) bands = bands.slice(1);
    else {
      header = -1;
      rows = picture;
      bands = bandsOf(rows, width);
    }
  }
  const all = bands.length;
  while (bands[0] && isMark(bands[0], rows, width)) bands = bands.slice(1);
  let foot = rows.length;
  let dropped = 0;
  const drop = (from: number) => {
    dropped += bands.length - from;
    foot = bands[from]!.top;
    bands = bands.slice(0, from);
  };

  // Marks and the copyright rule come in any order at the foot; the total line is above them.
  for (let changed = true; changed; ) {
    changed = false;
    const last = bands.length - 1;
    if (last >= 0 && isMark(bands[last]!, rows, width)) {
      drop(last);
      changed = true;
      continue;
    }
    for (let i = last; i >= Math.max(0, last - 4); i--) {
      if (!isCopyrightRule(bands[i]!, bands[i - 1])) continue;
      if (isSmallPrint(bands.slice(i + 1), bands[i]!)) {
        drop(i);
        changed = true;
      }
      break;
    }
  }
  if (bands.length > 0 && isTotal(bands[bands.length - 1]!, rows, width)) drop(bands.length - 1);
  if (header < 0 && bands.length === all) return null;

  const first = bands[0];
  const lastBand = bands[bands.length - 1];
  if (!first || !lastBand) return { top: 0, bottom: 0, minX: 0, maxX: width };
  return {
    top: header < 0 && bands.length + dropped === all ? 0 : Math.max(0, header, first.top - EDGE),
    bottom: foot === rows.length ? rows.length : Math.min(foot, lastBand.bottom + EDGE),
    minX: Math.min(...bands.map((b) => b.minX)),
    maxX: Math.max(...bands.map((b) => b.maxX)),
  };
}
