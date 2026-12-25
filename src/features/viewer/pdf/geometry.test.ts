import { describe, expect, it } from "vitest";
import { A4, GAP, anchorAt, bitmapWidth, clampScale, fitScale, layOut, nextStep, pageBeingRead, pageTop, pagesNear, percent, readingAnchor, scrollFor, type Scroll, type Size } from "./geometry";

const A4_LANDSCAPE = { width: 842, height: 595 };
const A3 = { width: 842, height: 1191 };
const paper = Array.from({ length: 20 }, () => A4);
const LAPTOP = { width: 1440, height: 780 };
const HALF = { width: 716, height: 780 };
const PHONE = { width: 390, height: 700 };

const fit = (pages: Size[], pane: Size) => layOut(pages, fitScale(pages, pane.width), pane);
/** What a browser does with a scroll position. */
const held = (layout: Size, pane: Size, to: Scroll): Scroll => ({
  left: Math.min(Math.max(to.left, 0), layout.width - pane.width),
  top: Math.min(Math.max(to.top, 0), layout.height - pane.height),
});

describe("fit and layout", () => {
  it("fills the pane with an ordinary paper, with no sideways scroll", () => {
    const layout = fit(paper, LAPTOP);
    expect(layout.width).toBe(LAPTOP.width);
    expect(layout.pages[0]).toMatchObject({ left: GAP, top: GAP, width: LAPTOP.width - 2 * GAP });
    expect(layout.pages[1]!.top).toBe(layout.pages[0]!.top + layout.pages[0]!.height + GAP);
  });

  it("shrinks a fold-out page instead of all the others", () => {
    const layout = fit([A4, A4, A3, A4], LAPTOP);
    expect(layout.width).toBe(LAPTOP.width);
    expect(layout.pages.map((p) => p.width)).toEqual([1416, 1416, 1416, 1416]);
    expect(layout.pages[2]!.scale).toBeCloseTo(1416 / 842);
  });

  it("centres a narrow cover above wide pages", () => {
    const [cover, second] = fit([A4, A4_LANDSCAPE, A4_LANDSCAPE], LAPTOP).pages;
    expect(second!.width).toBe(1416);
    expect(cover!.width).toBeLessThan(1416);
    expect(Math.abs(cover!.left + cover!.width / 2 - LAPTOP.width / 2)).toBeLessThanOrEqual(0.5);
  });

  it("does not scroll when there is nothing to scroll to", () => {
    expect(layOut([A4], 0.5, LAPTOP).height).toBeLessThanOrEqual(LAPTOP.height);
  });
});

describe("which pages", () => {
  it("can reach every page, the last one too", () => {
    for (const pane of [LAPTOP, HALF, PHONE]) {
      const layout = fit(paper, pane);
      for (const page of [0, 6, 19]) expect(pageBeingRead(layout, held(layout, pane, scrollFor(layout, pageTop(page), pane)), pane)).toBe(page);
    }
    const tiny = layOut(paper, 0.4, LAPTOP);
    expect(pageBeingRead(tiny, held(tiny, LAPTOP, { left: 0, top: 1e6 }), LAPTOP)).toBe(19);
  });

  it("keeps only the neighbourhood drawn", () => {
    const layout = fit(paper, PHONE);
    const [first, last] = pagesNear(layout, scrollFor(layout, pageTop(9), PHONE), PHONE);
    expect(first).toBeGreaterThanOrEqual(7);
    expect(last).toBeLessThanOrEqual(12);
    expect(pagesNear(layout, { left: 0, top: 0 }, PHONE)[0]).toBe(0);
  });
});

describe("keeping the reader's place", () => {
  it("stays on the page, and comes back to the same pixel, when the pane is halved and restored", () => {
    for (const [pane, half] of [[LAPTOP, HALF], [{ width: 768, height: 900 }, { width: 380, height: 900 }]] as const) {
      const wide = fit(paper, pane);
      const narrow = fit(paper, half);
      for (let top = 0; top < wide.height - pane.height; top += 7) {
        const scroll = { left: 0, top };
        const anchor = readingAnchor(wide, scroll, pane);
        const page = pageBeingRead(wide, scroll, pane);
        expect(pageBeingRead(narrow, held(narrow, half, scrollFor(narrow, anchor, half)), half)).toBe(page);
        expect(scrollFor(wide, anchor, pane).top).toBeCloseTo(top, 5);
      }
    }
  });

  it("rests a page at the top of the pane, and below the pill in a narrow one", () => {
    const wide = fit(paper, LAPTOP);
    const anchor = readingAnchor(wide, scrollFor(wide, pageTop(6), LAPTOP), LAPTOP);
    expect(anchor).toEqual(pageTop(6));
    const below = (pane: Size) => fit(paper, pane).pages[6]!.top - scrollFor(fit(paper, pane), anchor, pane).top;
    expect(below(LAPTOP)).toBe(GAP);
    expect(below(PHONE)).toBe(68);
  });

  it("zooms around the pointer", () => {
    const point = { x: 900, y: 500 };
    const before = layOut(paper, 1.5, LAPTOP);
    const anchor = anchorAt(before, { left: 0, top: 4000 }, LAPTOP, point);
    const after = layOut(paper, 3, LAPTOP);
    const again = anchorAt(after, scrollFor(after, anchor, LAPTOP), LAPTOP, point);
    expect(again.page).toBe(anchor.page);
    expect(again.fx).toBeCloseTo(anchor.fx, 5);
    expect(again.fy).toBeCloseTo(anchor.fy, 5);
  });

  it("takes the page's edge for a point in the gap", () => {
    const layout = fit(paper, LAPTOP);
    const first = layout.pages[0]!;
    expect(anchorAt(layout, { left: 0, top: first.height }, LAPTOP, { x: 700, y: GAP + 5 })).toMatchObject({ page: 0, fy: 1, y: GAP });
  });
});

describe("zoom and pixels", () => {
  it("steps past the current zoom and stops at the ends", () => {
    const real = 96 / 72;
    expect(percent(nextStep(real, 1))).toBe(110);
    expect(percent(nextStep(real, -1))).toBe(90);
    expect(percent(nextStep(0.87 * real, 1))).toBe(90);
    expect(nextStep(4 * real, 1)).toBe(4 * real);
    expect(percent(clampScale(99))).toBe(400);
    expect(percent(clampScale(0.01))).toBe(25);
  });

  it("is sharp until the cap, then as sharp as the cap allows", () => {
    expect(bitmapWidth({ width: 366, height: 518 }, 3, 8e6)).toBe(1098);
    const width = bitmapWidth({ width: 2000, height: 2830 }, 3, 8e6);
    expect(width * ((width * 2830) / 2000)).toBeLessThanOrEqual(8e6);
    expect(width).toBeGreaterThan(2300);
  });
});
