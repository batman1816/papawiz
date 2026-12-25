import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { compactSlices, pieces, sliceHeight } from "../compact";
import { pageRows } from "../crop";
import type { Row } from "../g4";
import { layoutQuestions } from "../layout";
import { TOTAL_TEMPLATES } from "../total-templates";
import { findTotalLine } from "../totals";
import fixture from "./g4-fixture.json";

const WIDTH = 1700;
const blank = (n: number): Row[] => Array.from({ length: n }, () => []);
/** A line of "text": a few short runs, `height` rows tall. */
const textRows = (x: number, to: number, height = 30): Row[] =>
  Array.from({ length: height }, () => Array.from({ length: Math.floor((to - x) / 20) }, (_, i) => [x + i * 20, x + i * 20 + 6]).flat());
const dots: Row = Array.from({ length: 150 }, (_, i) => [40 + i * 10, 43 + i * 10]).flat();
const answerLines = (n: number): Row[] => Array.from({ length: n }, () => [...blank(30), dots]).flat();

/** A row of the board's bold "(Total ..." made from its template, filled out to the length of the real line. */
function totalLine(x = 1000, template = 0): Row[] {
  const { height, bits } = TOTAL_TEMPLATES[template]!;
  const bytes = Buffer.from(bits, "base64");
  return Array.from({ length: height }, (_, y) => {
    const row: Row = [];
    for (let i = 0; i < 96; i++) {
      if (!((bytes[y * 12 + (i >> 3)]! >> (7 - (i & 7))) & 1)) continue;
      if (row.length && row[row.length - 1] === x + i) row[row.length - 1] = x + i + 1;
      else row.push(x + i, x + i + 1);
    }
    for (let i = x + 110; i < x + 600; i += 20) row.push(i, i + 6);
    return row;
  });
}

describe("G4 crop pictures", () => {
  it("reads the runs of an img2pdf crop", async () => {
    const src = await PDFDocument.load(Buffer.from(fixture.pdf, "base64"));
    const picture = pageRows(src, 0)!;
    expect(picture.width).toBe(203);
    expect(picture.rows).toEqual(fixture.rows);
  });
});

describe("the board's total line", () => {
  const question = [...textRows(40, 1000), ...blank(100)];

  it("is found at the foot of a question, with and without a rule or a heading under it", () => {
    const plain = findTotalLine([...question, ...totalLine()], WIDTH)!;
    expect(plain.bottom).toBeGreaterThanOrEqual(30);
    expect(plain.bottom).toBeLessThanOrEqual(question.length);
    const tail = findTotalLine([...question, ...totalLine(), [0, WIDTH], ...blank(30), ...textRows(10, 600)], WIDTH)!;
    expect(tail.bottom).toBe(plain.bottom);
  });

  it("leaves ordinary right-aligned text alone", () => {
    expect(findTotalLine([...question, ...textRows(1000, 1600, 35)], WIDTH)).toBeNull();
  });

  it("leaves a picture alone when much of it follows the line, or the line is all that stands above words", () => {
    expect(findTotalLine([...question, ...totalLine(), ...blank(400), ...textRows(40, 1000)], WIDTH)).toBeNull();
    expect(findTotalLine([...totalLine(), ...blank(40), ...textRows(40, 1000)], WIDTH)).toBeNull();
  });
});

describe("compact worksheets", () => {
  it("shortens working space and long runs of answer lines", () => {
    const rows = [...textRows(40, 1000), ...blank(900), ...answerLines(20)];
    const a = compactSlices(rows, WIDTH, 1);
    expect(a.lines).toBe(8);
    expect(sliceHeight(a.slices)).toBeLessThan(rows.length / 2);
    expect(a.slices[0]!.from).toBe(0);
    expect(a.slices[0]!.to).toBeGreaterThan(30);
  });

  it("keeps a gap inside a drawing", () => {
    const rows = [...textRows(40, 1000), ...blank(600), ...textRows(300, 500), ...blank(10)];
    expect(sliceHeight(compactSlices(rows, WIDTH, 1).slices)).toBe(rows.length);
  });

  it("offers a page break after a finished part, and only there", () => {
    const rows = [...textRows(40, 1000), ...answerLines(4), ...blank(40), ...textRows(40, 1000), ...blank(40), ...textRows(40, 900)];
    const a = compactSlices(rows, WIDTH, 1);
    expect(a.breaks).toHaveLength(1);
    const split = pieces(a.slices, a.breaks);
    expect(split).toHaveLength(2);
    expect(split.reduce((n, p) => n + sliceHeight(p), 0)).toBeCloseTo(sliceHeight(a.slices));
  });

  it("starts a question in pieces on a half-empty page instead of leaving it empty", () => {
    const q = (heights: number[]) => ({ segments: heights.map((height) => ({ width: 400, height })) });
    const questions = [q([300]), q([200, 300])];
    expect(layoutQuestions(questions, { keepTogether: true }).placements[1]!.page).toBe(1);
    expect(layoutQuestions(questions, { keepTogether: true, splitIfRoom: 200 }).placements.map((p) => p.page)).toEqual([0, 0, 1]);
  });
});
