import { describe, expect, it } from "vitest";
import { gradeFor, parseGrades } from "../grades";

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
