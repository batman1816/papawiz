import { describe, expect, it } from "vitest";
import { isSliver } from "../crop";
import { trimFurniture } from "../furniture";
import type { Row } from "../g4";
import { CAMBRIDGE_TOTAL_TEMPLATE } from "../total-templates";

const WIDTH = 1775;
const blank = (n: number): Row[] => Array.from({ length: n }, () => []);
const same = (n: number, row: Row): Row[] => Array.from({ length: n }, () => [...row]);
const text = (x: number, to: number, height = 30): Row[] => same(height, Array.from({ length: Math.floor((to - x) / 20) }, (_, i) => [x + i * 20, x + i * 20 + 6]).flat());
/** 70 bars, about half ink. */
const barcode = (n: number): Row[] => same(n, Array.from({ length: 70 }, (_, i) => [8 + i * 10, 8 + i * 10 + (i % 3) + 4]).flat());
const mark = (n: number, x = 1755): Row[] => same(n, [x, x + 10]);
const rule = (): Row[] => same(2, [26, 26 + 1723]);
const smallPrint = (): Row[] => same(22, Array.from({ length: 200 }, (_, i) => [30 + i * 8, 33 + i * 8]).flat());
/** Graph paper: its rows repeat like a barcode's, but are mostly white. */
const grid = (n: number): Row[] => Array.from({ length: n }, (_, y) => (y % 24 < 2 ? [100, 1300] : Array.from({ length: 50 }, (_, i) => [100 + i * 24, 102 + i * 24]).flat()));

function total(x = 1600): Row[] {
  const { height, bits } = CAMBRIDGE_TOTAL_TEMPLATE;
  const bytes = Buffer.from(bits, "base64");
  return Array.from({ length: height }, (_, y) => {
    const row: Row = [];
    for (let i = 0; i < 96; i++) {
      if (!((bytes[y * 12 + (i >> 3)]! >> (7 - (i & 7))) & 1)) continue;
      if (row.length && row[row.length - 1] === x + i) row[row.length - 1] = x + i + 1;
      else row.push(x + i, x + i + 1);
    }
    row.push(x + 130, x + 139);
    return row;
  });
}

const question = [...text(60, 1500), ...blank(60), ...text(60, 1500)];

describe("Cambridge page furniture", () => {
  it("leaves an ordinary question alone", () => {
    expect(trimFurniture([...blank(5), ...question, ...blank(20)], WIDTH)).toBeNull();
  });

  it("cuts a barcode strip with its corner mark off the top, and nothing of the question", () => {
    const head = [...barcode(24), ...mark(6), ...blank(60)];
    const t = trimFurniture([...head, ...question], WIDTH)!;
    expect(t.top).toBeGreaterThanOrEqual(24);
    expect(t.top).toBeLessThan(head.length);
    expect(t.bottom).toBe(head.length + question.length);
    expect(t.minX).toBe(60);
  });

  it("keeps the picture whole when something touches the barcode", () => {
    expect(trimFurniture([...barcode(24), ...question], WIDTH)).toBeNull();
  });

  it("reports a page with only a barcode or a copyright rule as empty", () => {
    for (const rows of [[...barcode(24), ...blank(300)], [...blank(40), ...rule(), ...blank(20)]]) {
      const t = trimFurniture(rows, WIDTH)!;
      expect(t.bottom).toBe(t.top);
    }
  });

  it("does not take graph paper for a barcode", () => {
    expect(trimFurniture([...grid(400), ...blank(20)], WIDTH)).toBeNull();
  });

  it("cuts marks, the copyright rule with its small print, and the total line at the foot", () => {
    const rows = [...question, ...blank(40), ...total(), ...blank(60), ...rule(), ...blank(14), ...smallPrint(), ...blank(8), ...smallPrint(), ...blank(30), ...mark(16)];
    const t = trimFurniture(rows, WIDTH)!;
    expect(t.top).toBe(0);
    expect(t.bottom).toBeGreaterThanOrEqual(question.length);
    expect(t.bottom).toBeLessThanOrEqual(question.length + 40);
  });

  it("keeps a box or an answer line that only looks like the rule, a total above the question, and other text at the right", () => {
    const box = [...rule(), ...same(200, [26, 28, 1747, 1749]), ...rule()];
    expect(trimFurniture([...question, ...blank(30), ...box, ...blank(20)], WIDTH)).toBeNull();
    expect(trimFurniture([...question, ...blank(30), ...rule(), ...blank(30), ...text(60, 1500, 34)], WIDTH)).toBeNull();
    expect(trimFurniture([...total(), ...blank(40), ...question], WIDTH)).toBeNull();
    expect(trimFurniture([...question, ...blank(40), ...text(1600, 1739, 35)], WIDTH)).toBeNull();
  });
});

describe("a last page with only the top of the next question", () => {
  it("is a single line sliced by the foot of the picture", () => {
    expect(isSliver({ rows: [...blank(12), ...text(200, 600, 20)], width: WIDTH })).toBe(true);
    expect(isSliver({ rows: [...blank(12), ...text(200, 600, 20), ...blank(6)], width: WIDTH })).toBe(false);
    expect(isSliver({ rows: [...text(200, 600, 20), ...blank(6), ...text(200, 600, 20)], width: WIDTH })).toBe(false);
    // the marks at the right edge belong to this question
    expect(isSliver({ rows: [...blank(12), ...text(1600, 1700, 20)], width: WIDTH })).toBe(false);
    expect(isSliver({ rows: [...blank(80), ...text(200, 600, 20)], width: WIDTH })).toBe(false);
  });
});
