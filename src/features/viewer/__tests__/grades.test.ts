import { describe, expect, it } from "vitest";
import { gradeFor, gradeTables, parseGrades, type Boundary } from "../grades";

const letters = [{ grade: "A*", min: 72 }, { grade: "A", min: 60 }, { grade: "B", min: 48 }];

describe("where a mark lands", () => {
  it("finds the grade and the way to the next one", () => {
    expect(gradeFor(letters, 72)).toEqual({ grade: "A*", next: null });
    expect(gradeFor(letters, 71)).toEqual({ grade: "A", next: { grade: "A*", more: 1 } });
    expect(gradeFor(letters, 48)).toEqual({ grade: "B", next: { grade: "A", more: 12 } });
    expect(gradeFor(letters, 0)).toEqual({ grade: null, next: { grade: "B", more: 48 } });
  });

  it("works with numbers for grades", () => {
    expect(gradeFor([{ grade: "9", min: 150 }, { grade: "8", min: 130 }], 149)).toEqual({ grade: "8", next: { grade: "9", more: 1 } });
  });
});

describe("which tables a student gets", () => {
  const paper: Boundary = { scope: "paper", option: null, papers: null, max_mark: 80, grades: letters };
  const set = (...papers: string[]): Boundary => ({ scope: "combined", option: "BX", papers: papers.length ? papers : null, max_mark: 200, grades: letters });

  it("puts the longest set first and drops sets of one paper", () => {
    const t = gradeTables([paper, set("42"), set("22", "42", "62"), set("22", "42", "52"), set("12", "22", "33", "42", "52")], "9702|2024|May/Jun|4|2");
    expect(t.paper).toBe(paper);
    expect(t.together.map((b) => b.papers?.join(" "))).toEqual(["12 22 33 42 52", "22 42 52", "22 42 62"]);
  });

  it("keeps a table the board gives without naming papers", () => {
    expect(gradeTables([set()], "YLA11|2024|May/Jun|1|")).toMatchObject({ paper: null, together: [{ papers: null }], guide: false, scaled: false });
  });

  it("knows where raw marks can't be added up, and where the numbers are only a guide", () => {
    const scaled = (key: string) => gradeTables([], key).scaled;
    expect([scaled("0625|2024|May/Jun|4|2"), scaled("4024|2024|May/Jun|1|2"), scaled("5054|2023|May/Jun|1|2")]).toEqual([true, true, true]);
    expect([scaled("0580|2024|May/Jun|4|2"), scaled("4024|2025|May/Jun|1|2"), scaled("5054|2022|May/Jun|1|2"), scaled("YMA01|2024|Jan|WMA11|")]).toEqual([false, false, false, false]);
    expect([gradeTables([], "4MA1|2024|May/Jun|1H|").guide, gradeTables([], "4024|2024|May/Jun|1|2").guide]).toEqual([true, false]);
  });
});

describe("reading pasted grades", () => {
  it("takes commas, lines, colons and any order", () => {
    for (const text of ["A* 72, A 60, B 48", "A*\t72\nA\t60\nB\t48\n", "B: 48; A: 60; A* = 72", "A* 72 A 60 B 48 U 0"]) expect(parseGrades(text, 80)).toEqual(letters);
    expect(parseGrades("9 150, 8 130, 7 110", 200)).toEqual([{ grade: "9", min: 150 }, { grade: "8", min: 130 }, { grade: "7", min: 110 }]);
  });

  it("says what is wrong", () => {
    expect(parseGrades("", 80)).toMatch(/type the grades/);
    expect(parseGrades("A 60, B", 80)).toBe('"B" needs its lowest mark after it, like: B 60.');
    expect(parseGrades("A sixty", 80)).toMatch(/lowest mark/);
    expect(parseGrades("A 90", 80)).toBe("A starts above the max mark of 80.");
    expect(parseGrades("A 60, A 50", 80)).toMatch(/twice/);
    expect(parseGrades("A 60, B 60", 80)).toMatch(/same lowest mark/);
    expect(parseGrades("<b> 60", 80)).toMatch(/doesn't look like a grade/);
    expect(parseGrades("U 0", 80)).toMatch(/leave U out/);
  });
});
