import * as lib from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../pdf/document", () => ({ openDocument: vi.fn() }));
const { drawOn, pageMatrix } = await import("../export");

const to = ([a, b, c, d, e, f]: number[], x: number, y: number) => [a! * x + c! * y + e!, b! * x + d! * y + f!].map((n) => n + 0);

describe("putting drawings into the PDF", () => {
  // a page of 200 by 100 whose own corner is at (10, 20)
  const box = { x: 10, y: 20, width: 200, height: 100 };
  it("finds the corner the reader sees as top left, however the page is turned", () => {
    expect(to(pageMatrix(box, 0), 0, 0)).toEqual([10, 120]);
    expect(to(pageMatrix(box, 0), 30, 5)).toEqual([40, 115]);
    // turned 90 clockwise: the bottom left corner is shown top left, going right means going up
    expect(to(pageMatrix(box, 90), 0, 0)).toEqual([10, 20]);
    expect(to(pageMatrix(box, 90), 30, 5)).toEqual([15, 50]);
    expect(to(pageMatrix(box, 180), 30, 5)).toEqual([180, 25]);
    expect(to(pageMatrix(box, 270), 30, 5)).toEqual([205, 90]);
    expect(to(pageMatrix(box, -90), 30, 5)).toEqual([205, 90]);
    expect(to(pageMatrix(box, 0, 2), 30, 5)).toEqual([25, 117.5]);
  });

  it("keeps the pages and leaves the ones without drawings alone", async () => {
    const pdf = await lib.PDFDocument.create();
    pdf.addPage([595, 842]);
    pdf.addPage([595, 842]);
    const picture = vi.fn();
    await drawOn(lib, pdf, new Map([[2, [{ t: "hl", c: "#ffd93d", w: 12, p: [10, 10, 90, 10] }, { t: "rect", c: "#e5322d", w: 2, p: [10, 20, 60, 50] }]], [9, [{ t: "pen", c: "#111111", w: 1, p: [1, 1] }]]]), picture);
    const again = await lib.PDFDocument.load(await pdf.save());
    expect(again.getPageCount()).toBe(2);
    expect(again.getPage(0).node.Contents()).toBeUndefined();
    expect(again.getPage(1).node.Contents()).toBeDefined();
    expect(picture).not.toHaveBeenCalled();
  });
});
