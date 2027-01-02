import { describe, expect, it } from "vitest";
import { boxOf, flatten, merge, moved, readMarks, simplify, stepsOf, svgPath, topmost, touches, wrap, type Mark, type Measure, type Stroke } from "../marks";

const measure: Measure = (line, size) => line.length * size * 0.5;
const pen = (p: number[], o: Partial<Stroke> = {}): Stroke => ({ t: "pen", c: "#111111", w: 2, p, ...o });

/** The furthest any of the student's points ends up from the line we draw. */
function off(raw: number[]): number {
  const mark = pen(simplify(raw));
  const line = flatten(stepsOf(mark))[0]!;
  let worst = 0;
  for (let i = 0; i < raw.length; i += 2) {
    let best = Infinity;
    for (let j = 0; j + 3 < line.length; j += 2) {
      const [ax, ay, bx, by] = [line[j]!, line[j + 1]!, line[j + 2]!, line[j + 3]!];
      const t = Math.min(1, Math.max(0, ((raw[i]! - ax) * (bx - ax) + (raw[i + 1]! - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      best = Math.min(best, Math.hypot(raw[i]! - ax - t * (bx - ax), raw[i + 1]! - ay - t * (by - ay)));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

describe("a line drawn by hand", () => {
  const circle = Array.from({ length: 200 }, (_, i) => [100 + 40 * Math.cos(i / 31.8), 100 + 40 * Math.sin(i / 31.8)]).flat();
  const square = [[0, 0], [60, 0], [60, 60], [0, 60], [0, 0]].flatMap(([x, y], i, all) => (all[i + 1] ? Array.from({ length: 30 }, (_, k) => [x! + ((all[i + 1]![0]! - x!) * k) / 30, y! + ((all[i + 1]![1]! - y!) * k) / 30]).flat() : [x!, y!]));
  const hook = [...Array.from({ length: 60 }, (_, i) => [i * 2, 0]).flat(), ...Array.from({ length: 30 }, (_, i) => [118 + 8 * Math.sin(i / 10), 8 - 8 * Math.cos(i / 10)]).flat()];
  const scribble = Array.from({ length: 300 }, (_, i) => [50 + i * 0.7, 80 + 12 * Math.sin(i / 7) + 4 * Math.sin(i / 2.3)]).flat();

  it("is saved with far fewer points", () => {
    expect(simplify(circle).length).toBeLessThan(circle.length / 5);
    expect(simplify(square)).toEqual([0, 0, 60, 0, 60, 60, 0, 60, 0, 0]);
    expect(simplify([1.234, 5.678])).toEqual([1.2, 5.7]);
  });
  it("still looks like what was drawn, corners too", () => {
    for (const raw of [circle, square, hook, scribble]) expect(off(raw)).toBeLessThan(0.6);
  });
  it("can be a dot", () => {
    expect(svgPath(pen([5, 6]))).toBe("M5 6L5.01 6");
  });
});

describe("finding a mark", () => {
  const line = pen([10, 10, 110, 10]);
  const under: Mark = { t: "hl", c: "#ffd93d", w: 12, p: [10, 10, 110, 10] };
  const box: Mark = { t: "rect", c: "#111111", w: 2, p: [200, 50, 100, 20] };
  const text: Mark = { t: "text", c: "#111111", w: 10, p: [300, 300], x: "ab\nabcd" };

  it("knows how big it is", () => {
    expect(boxOf(line, measure)).toEqual({ left: 9, top: 9, right: 111, bottom: 11 });
    expect(boxOf(box, measure)).toEqual({ left: 99, top: 19, right: 201, bottom: 51 });
    expect(boxOf(text, measure)).toEqual({ left: 300, top: 300, right: 320, bottom: 325 });
  });
  it("feels the line, not the empty middle", () => {
    expect(touches(box, { x: 150, y: 20 }, 2, measure)).toBe(true);
    expect(touches(box, { x: 150, y: 35 }, 2, measure)).toBe(false);
    expect(touches({ ...box, t: "oval" }, { x: 101, y: 21 }, 2, measure)).toBe(false);
    expect(touches(text, { x: 310, y: 312 }, 0, measure)).toBe(true);
  });
  it("takes the pen before the highlight below it", () => {
    expect(topmost([line, under], { x: 50, y: 10 }, 1, measure)).toBe(line);
    expect(topmost([line, under], { x: 50, y: 15 }, 1, measure)).toBe(under);
    expect(topmost([line, under], { x: 50, y: 40 }, 1, measure)).toBeUndefined();
  });
  it("never moves it off the page", () => {
    expect(moved(line, -500, 5, { width: 595, height: 842 }, measure).p).toEqual([1, 15, 101, 15]);
  });
});

describe("text", () => {
  it("breaks between words, and inside one that is too long", () => {
    expect(wrap("the cat sat  ", 10, 40, measure)).toBe("the cat\nsat");
    expect(wrap("photosynthesis", 10, 40, measure)).toBe("photosyn\nthesis");
    expect(wrap("a\n\nb", 10, 40, measure)).toBe("a\n\nb");
  });
  it("cuts a long Bangla word between letters, never off its vowel sign", () => {
    const word = "বিশ্ববিদ্যালয়গুলোর";
    const lines = wrap(word, 10, 25, measure).split("\n");
    expect(lines.join("")).toBe(word);
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(line).not.toMatch(/^\p{M}/u);
    expect(wrap("👩‍🔬👩‍🔬", 10, 30, measure)).toBe("👩‍🔬\n👩‍🔬");
  });
});

describe("saved drawings", () => {
  const [a, b, c, d] = [pen([1, 1]), pen([2, 2]), pen([3, 3]), pen([4, 4])];
  it("leave out what can't be drawn", () => {
    expect(readMarks([a, { ...a, c: "red" }, { ...a, p: [1] }, { ...a, p: [1, null] }, { t: "star", c: "#111111", w: 1, p: [1, 1, 2, 2] }, null, 3, { t: "rect", c: "#111111", w: 1, p: [1, 1] }])).toEqual([a]);
    expect(readMarks("x")).toEqual([]);
  });
  it("from two tabs come together", () => {
    // I drew c and rubbed out a, the other tab drew d
    expect(merge([a, b], [b, c], [a, b, d])).toEqual([b, d, c]);
    const theirs = [a, b];
    expect(merge([a], [a], theirs)).toBe(theirs);
    const mine = [a];
    expect(merge(theirs, mine, theirs)).toBe(mine);
    expect(merge([], [{ ...a }], [a])).toEqual([a]);
  });
});
