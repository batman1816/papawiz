import { describe, expect, it } from "vitest";
import { buildSolutionLines, cleanSolutionText, readSolution, solutionPartLabel, SOLUTION_HEADING } from "../solution";
import type { RenderItem } from "../types";

const measure = (_f: string, size: number, t: string) => t.length * size * 0.5;
const base = { question_number: "7" } as Pick<RenderItem, "question_number">;
const mk = (solution: unknown) => ({ ...base, solution }) as RenderItem;

describe("cleanSolutionText", () => {
  it("rewrites the root sign and strips tex", () => {
    expect(cleanSolutionText("\u221a16 and \u221a(x + 1)")).toBe("sqrt(16) and sqrt(x + 1)");
    expect(cleanSolutionText("$\\frac{1}{2}\\times 4$")).toBe("1/2\u00d7 4");
  });
});

describe("solutionPartLabel", () => {
  it("brackets bare letters, drops the question number, keeps the rest", () => {
    expect(solutionPartLabel("a", "7")).toBe("(a)");
    expect(solutionPartLabel("7(a)", "7")).toBe("(a)");
    expect(solutionPartLabel("(ii)", "7")).toBe("(ii)");
    expect(solutionPartLabel(null, "7")).toBeNull();
    expect(solutionPartLabel("  ", "7")).toBeNull();
    expect(solutionPartLabel(5, "7")).toBeNull();
  });
});

describe("readSolution", () => {
  it("is null for anything without a usable step or answer", () => {
    for (const s of [undefined, null, 3, "x", {}, { steps: [], final: [] }, { steps: [{ text: "  " }, { part: "a" }, null], final: "no" }]) {
      expect(readSolution(mk(s))).toBeNull();
    }
  });
  it("keeps good entries, drops bad ones and caps their number and length", () => {
    const sol = readSolution(mk({ steps: [{ part: "a", text: "ok" }, { text: 5 }, "plain", ...Array.from({ length: 100 }, () => ({ part: null, text: "x".repeat(5000) }))], final: [], notes: 4 }))!;
    expect(sol.steps.length).toBe(60);
    expect(sol.steps[0]).toEqual({ part: "(a)", text: "ok" });
    expect(sol.steps[1]).toEqual({ part: null, text: "plain" });
    expect(sol.steps[2]!.text.length).toBe(1200);
    expect(sol.notes).toBe("");
  });
});

describe("buildSolutionLines", () => {
  it("is empty without a solution", () => {
    expect(buildSolutionLines(mk(null), { width: 400 }, measure)).toEqual([]);
  });
  it("starts with a spacer then the heading, orders steps then final then notes, all in the solution block", () => {
    const lines = buildSolutionLines(mk({ steps: [{ part: "a", text: "first" }, { part: "a", text: "second" }, { part: "b", text: "third" }], final: [{ part: "a", text: "5" }, { part: "b", text: "6" }], notes: "mind the sign" }), { width: 400 }, measure);
    expect(lines[0]!.spacer).toBe(true);
    expect(lines[1]!.text).toBe(SOLUTION_HEADING);
    expect(lines.filter((l) => !l.spacer).every((l) => l.block === "solution")).toBe(true);
    const t = lines.map((l) => l.text);
    expect(t.slice(2)).toEqual(["(a)", "1. first", "2. second", "(b)", "1. third", "Final answers", "(a) 5", "(b) 6", "Notes: mind the sign"]);
    expect(lines.find((l) => l.text === "(a)")!.font).toBe("bold");
    expect(lines[lines.length - 1]!.keepNext).toBe(false);
  });
  it("wraps inside the width and caps long solutions with a note", () => {
    const steps = Array.from({ length: 60 }, () => ({ part: null, text: "word ".repeat(100) }));
    const lines = buildSolutionLines(mk({ steps, final: [] }), { width: 200, maxLines: 30 }, measure);
    expect(lines.length).toBe(31);
    expect(lines[30]!.text).toContain("shortened");
    for (const l of lines) expect(measure("regular", l.size, l.text) + l.indent).toBeLessThanOrEqual(200);
  });
});
