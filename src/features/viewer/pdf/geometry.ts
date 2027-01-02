/** Where pages go, what is on screen, and how to keep the reader's place. No DOM in here. */

/** In PDF points for a page, in CSS pixels for a pane. */
export type Size = { width: number; height: number };
/** A laid-out page in CSS pixels. `scale` is CSS pixels per PDF point. */
export type Box = Size & { left: number; top: number; scale: number };
export type Layout = Size & { pages: Box[] };
export type Scroll = { left: number; top: number };
/**
 * A spot on a page (`fx`, `fy` are fractions of it) and where in the pane it sits: `x` a fraction of the pane's width,
 * `y` in pixels from its top, or from where a page rests when `resting`.
 */
export type Anchor = { page: number; fx: number; fy: number; x: number; y: number; resting?: boolean };

export const A4: Size = { width: 595, height: 842 };
/** Black space around and between pages. */
export const GAP = 12;
/** The page crossing this line, a third of the way down the pane, is the one being read. */
const READING_LINE = 1 / 3;

/** 100% is real size: a PDF point is 1/72 inch, a CSS pixel 1/96. */
const REAL_SIZE = 96 / 72;
const STEPS = [25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400];
const MIN_SCALE = 0.25 * REAL_SIZE;
const MAX_SCALE = 4 * REAL_SIZE;

/** How far down the pane a page rests after a jump to it. In a narrow pane the pill would hide its first line, so it goes below. */
const restingLine = (pane: Size) => (pane.width < 480 ? 68 : GAP);

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

export const percent = (scale: number) => Math.round((scale / REAL_SIZE) * 100);
export const clampScale = (scale: number) => clamp(scale, MIN_SCALE, MAX_SCALE);

/** The next zoom step up or down, or the same scale when there is none. */
export function nextStep(scale: number, direction: 1 | -1): number {
  const now = percent(scale);
  const step = direction > 0 ? STEPS.find((s) => s > now) : STEPS.findLast((s) => s < now);
  return step === undefined ? scale : (step / 100) * REAL_SIZE;
}

/** The width most pages have. Wider pages are shrunk to it, so one fold-out sheet doesn't make all the others tiny. */
function usualWidth(pages: Size[]): number {
  const widths = pages.map((p) => p.width).sort((a, b) => a - b);
  return widths[Math.floor(widths.length / 2)] ?? A4.width;
}

export function fitScale(pages: Size[], paneWidth: number): number {
  return Math.max(paneWidth - 2 * GAP, 1) / usualWidth(pages);
}

/** Whole pixels everywhere, so a page's bitmap is not blurred by landing between two of them. */
export function layOut(pages: Size[], scale: number, pane: Size): Layout {
  const usual = usualWidth(pages);
  const width = Math.max(pane.width, Math.round(usual * scale) + 2 * GAP);
  let next = restingLine(pane);
  const boxes = pages.map((page) => {
    const drawn = scale * Math.min(1, usual / page.width);
    const w = Math.round(page.width * drawn);
    const box = { left: Math.round((width - w) / 2), top: next, width: w, height: Math.round(page.height * drawn), scale: w / page.width };
    next = box.top + box.height + GAP;
    return box;
  });
  // enough room below for the last page to reach the reading line, or its number would never show
  const room = Math.ceil((boxes.at(-1)?.top ?? 0) + pane.height * (1 - READING_LINE)) + 1;
  return { pages: boxes, width, height: Math.max(next, room) };
}

/** The page at a height of the layout. The gap below a page belongs to it. */
function pageAt(layout: Layout, y: number): number {
  return Math.max(0, layout.pages.findLastIndex((p) => p.top <= y));
}

export function pageBeingRead(layout: Layout, scroll: Scroll, pane: Size): number {
  return pageAt(layout, scroll.top + pane.height * READING_LINE);
}

/** First and last page to keep drawn: those on screen, and a screenful each way. */
export function pagesNear(layout: Layout, scroll: Scroll, pane: Size): [first: number, last: number] {
  return [pageAt(layout, scroll.top - pane.height), pageAt(layout, scroll.top + 2 * pane.height)];
}

/** The spot of the paper under a point of the pane. A point between two pages counts as the nearest edge. */
export function anchorAt(layout: Layout, scroll: Scroll, pane: Size, point: { x: number; y: number }): Anchor {
  const page = pageAt(layout, scroll.top + point.y);
  const box = layout.pages[page]!;
  const x = clamp(scroll.left + point.x, box.left, box.left + box.width);
  const y = clamp(scroll.top + point.y, box.top, box.top + box.height);
  return { page, fx: (x - box.left) / box.width, fy: (y - box.top) / box.height, x: (x - scroll.left) / pane.width, y: y - scroll.top };
}

/** What to hold still when the size changes: the top of the page being read if it shows, else what is on the reading line. */
export function readingAnchor(layout: Layout, scroll: Scroll, pane: Size): Anchor {
  const top = layout.pages[pageBeingRead(layout, scroll, pane)]!.top - scroll.top;
  const anchor = anchorAt(layout, scroll, pane, { x: pane.width / 2, y: top >= 0 ? top : pane.height * READING_LINE });
  const rest = restingLine(pane);
  return top >= 0 && top <= rest ? { ...anchor, y: top - rest, resting: true } : anchor;
}

export function pageTop(page: number): Anchor {
  return { page, fx: 0.5, fy: 0, x: 0.5, y: 0, resting: true };
}

/** The scroll position that puts the anchor back where it was. */
export function scrollFor(layout: Layout, anchor: Anchor, pane: Size): Scroll {
  const box = layout.pages[Math.min(anchor.page, layout.pages.length - 1)]!;
  const y = anchor.resting ? anchor.y + restingLine(pane) : anchor.y;
  return { left: box.left + anchor.fx * box.width - anchor.x * pane.width, top: box.top + anchor.fy * box.height - y };
}

/** Pixels of one page on a phone. iPhones refuse canvases over 16.7 million and run out of memory with a few of that size. */
export const PHONE_PIXELS = 8_000_000;

/** Bitmap width for a page: sharp for the screen, but never more than `maxPixels` in all. */
export function bitmapWidth(box: Size, pixelRatio: number, maxPixels: number): number {
  return Math.floor(box.width * Math.min(pixelRatio, Math.sqrt(maxPixels / (box.width * box.height))));
}
