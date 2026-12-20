import { describe, expect, it } from "vitest";
import { A4, CONTENT, DEFAULT_NUMBER_X, SPACING, centredRotatedText, formatDuration, gridCells, gridRows, layoutQuestions } from "../layout";

const seg = (width: number, height: number, x?: number) => ({ width, height, x });

describe("layoutQuestions", () => {
  it("places the first segment at the top of the first page at 100% and its original x", () => {
    const { pages, placements } = layoutQuestions([{ numberX: 49.6, segments: [seg(485, 300, 72)] }]);
    expect(pages).toBe(1);
    const p = placements[0]!;
    expect(p.scale).toBe(1);
    expect(p.x).toBe(72);
    expect(p.y).toBeCloseTo(CONTENT.top - 300);
    expect(p.width).toBe(485);
    expect(p.number).toEqual({ x: 49.6, y: CONTENT.top - SPACING.firstBaseline });
  });

  it("keeps segments whole: a segment that doesn't fit moves to the next page", () => {
    const { pages, placements } = layoutQuestions([
      { segments: [seg(480, 500)] },
      { segments: [seg(480, 400)] },
    ]);
    expect(pages).toBe(2);
    expect(placements[1]!.page).toBe(1);
    expect(placements[1]!.y).toBeCloseTo(CONTENT.top - 400);
    for (const p of placements) {
      expect(p.y).toBeGreaterThanOrEqual(CONTENT.bottom - 1e-6);
      expect(p.y + p.height).toBeLessThanOrEqual(CONTENT.top + 1e-6);
    }
  });

  it("stacks small questions with gaps and numbers each first segment only", () => {
    const { pages, placements } = layoutQuestions([
      { segments: [seg(400, 100), seg(400, 80)] },
      { segments: [seg(400, 120)] },
    ]);
    expect(pages).toBe(1);
    const [a, b, c] = placements;
    expect(a!.number).toBeDefined();
    expect(b!.number).toBeUndefined();
    expect(c!.number).toBeDefined();
    expect(a!.y - (b!.y + b!.height)).toBeCloseTo(SPACING.segment);
    expect(b!.y - (c!.y + c!.height)).toBeCloseTo(SPACING.question);
  });

  it("scales down only segments wider than the room right of the number", () => {
    const wide = layoutQuestions([{ numberX: 49.6, segments: [seg(700, 200, 10)] }]).placements[0]!;
    const room = CONTENT.right - (49.6 + SPACING.numberRoom);
    expect(wide.scale).toBeCloseTo(room / 700);
    expect(wide.x).toBeCloseTo(49.6 + SPACING.numberRoom);
    expect(wide.x + wide.width).toBeCloseTo(CONTENT.right);
    const normal = layoutQuestions([{ numberX: 49.6, segments: [seg(480, 200, 72)] }]).placements[0]!;
    expect(normal.scale).toBe(1);
  });

  it("shrinks a segment taller than a whole page so it still fits", () => {
    const p = layoutQuestions([{ segments: [seg(300, 2000)] }]).placements[0]!;
    expect(p.height).toBeCloseTo(CONTENT.height);
    expect(p.y).toBeCloseTo(CONTENT.bottom);
  });

  it("keeps crops inside the right margin and right of the number", () => {
    const p = layoutQuestions([{ numberX: 49.6, segments: [seg(500, 100, 120)] }]).placements[0]!;
    expect(p.x + p.width).toBeLessThanOrEqual(CONTENT.right + 1e-6);
    const q = layoutQuestions([{ numberX: 49.6, segments: [seg(300, 100, 20)] }]).placements[0]!;
    expect(q.x).toBeGreaterThanOrEqual(49.6 + SPACING.numberRoom);
  });

  it("falls back to the default number position", () => {
    const p = layoutQuestions([{ segments: [seg(400, 100)] }]).placements[0]!;
    expect(p.number!.x).toBe(DEFAULT_NUMBER_X);
  });

  it("returns no pages for no questions", () => {
    expect(layoutQuestions([])).toEqual({ pages: 0, placements: [] });
  });

  it("never overlaps two placements on the same page", () => {
    const qs = Array.from({ length: 30 }, (_, i) => ({ segments: [seg(480, 60 + ((i * 97) % 500)), seg(480, 40 + ((i * 53) % 300))] }));
    const { placements } = layoutQuestions(qs);
    const byPage = new Map<number, typeof placements>();
    for (const p of placements) byPage.set(p.page, [...(byPage.get(p.page) ?? []), p]);
    for (const list of byPage.values()) {
      for (let i = 1; i < list.length; i++) expect(list[i]!.y + list[i]!.height).toBeLessThanOrEqual(list[i - 1]!.y + 1e-6);
    }
  });
});

describe("grid and misc maths", () => {
  it("lays out grid cells row by row", () => {
    const cells = gridCells(10, 4, { width: 50, height: 20 }, { x: 40, top: 700 });
    expect(cells[0]).toMatchObject({ x: 40, y: 680 });
    expect(cells[3]).toMatchObject({ x: 190, y: 680 });
    expect(cells[4]).toMatchObject({ x: 40, y: 660 });
    expect(gridRows(10, 4)).toBe(3);
    expect(gridRows(8, 4)).toBe(2);
  });

  it("centres rotated text on the page", () => {
    const at = centredRotatedText(200, 40, 0);
    expect(at.x).toBeCloseTo(A4.width / 2 - 100);
    expect(at.y).toBeCloseTo(A4.height / 2 - 20);
    const r = centredRotatedText(200, 40, 90);
    expect(r.x).toBeCloseTo(A4.width / 2 + 20);
    expect(r.y).toBeCloseTo(A4.height / 2 - 100);
  });

  it("formats durations", () => {
    expect(formatDuration(90)).toBe("1 hour 30 minutes");
    expect(formatDuration(45)).toBe("45 minutes");
    expect(formatDuration(120)).toBe("2 hours");
    expect(formatDuration(61)).toBe("1 hour 1 minute");
    expect(formatDuration(null)).toBe("");
  });
});
