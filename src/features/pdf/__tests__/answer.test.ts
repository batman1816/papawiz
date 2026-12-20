import { describe, expect, it } from "vitest";
import { buildAnswerLines, groupByPart } from "../answer";
import type { RenderItem } from "../types";

const measure = (_f: string, size: number, t: string) => t.length * size * 0.5;
const doc = (...texts: string[]) => ({ v: 1, blocks: texts.map((t) => ({ type: "paragraph", inlines: [{ type: "text", text: t }] })) });

function item(extra: Partial<RenderItem> = {}): RenderItem {
  return {
    position: 1,
    question_id: "q1",
    part_ids: null,
    marks: 5,
    natural_marks: 5,
    marks_override: null,
    locked: false,
    question_number: "7",
    source: null,
    type: "structured",
    difficulty: "medium",
    assets: [],
    parts: [
      { id: "a", label: "7(a)", marks: 2, parent_id: null },
      { id: "b", label: "7(b)", marks: 3, parent_id: null },
    ],
    mark_scheme: [
      { part_id: "b", content: doc("M1 for 3x = 12", "A1 x = 4"), marks: 3, guidance: "allow 4.0" },
      { part_id: "a", content: doc("B1 for 5"), marks: 2, guidance: null },
    ],
    answers: [{ part_id: "a", type: "final", value: "5" }],
    ...extra,
  };
}

const texts = (lines: ReturnType<typeof buildAnswerLines>) => lines.map((l) => l.text);

describe("groupByPart", () => {
  it("orders whole-question entries first, then parts in paper order (not row order)", () => {
    const groups = groupByPart(item({ mark_scheme: [...item().mark_scheme, { part_id: null, content: doc("general"), marks: null, guidance: null }] }));
    expect(groups.map((g) => g.key)).toEqual([null, "a", "b"]);
  });
});

describe("buildAnswerLines (teacher)", () => {
  it("starts with a clear heading and lists parts a then b with marks, answers and guidance", () => {
    const lines = buildAnswerLines(item(), { number: 3, mode: "teacher", width: 500 }, measure);
    const t = texts(lines);
    expect(t[0]).toBe("Answer / mark scheme \u00b7 Question 3 \u00b7 5 marks");
    expect(lines[0]!.heading).toBe(true);
    expect(lines[0]!.keepNext).toBe(true);
    expect(t.indexOf("(a) [2 marks]")).toBeGreaterThan(0);
    expect(t.indexOf("(a) [2 marks]")).toBeLessThan(t.indexOf("(b) [3 marks]"));
    expect(t).toContain("Answer: 5");
    expect(t).toContain("M1 for 3x = 12");
    expect(t).toContain("Guidance: allow 4.0");
    // body text under a part heading is indented
    expect(lines.find((l) => l.text === "A1 x = 4")!.indent).toBeGreaterThan(0);
    expect(lines[lines.length - 1]!.keepNext).toBe(false);
  });

  it("adds the re-mark line only when the override differs from the board's marks", () => {
    const re = texts(buildAnswerLines(item({ marks: 3, marks_override: 3, natural_marks: 5 }), { number: 1, mode: "teacher", width: 500 }, measure));
    expect(re).toContain("Re-marked: board mark 5, set to 3. The mark scheme below is the board's original.");
    expect(re[0]).toContain("3 marks");
    const same = texts(buildAnswerLines(item({ marks_override: 5 }), { number: 1, mode: "teacher", width: 500 }, measure));
    expect(same.join(" ")).not.toContain("Re-marked");
    const none = texts(buildAnswerLines(item(), { number: 1, mode: "teacher", width: 500 }, measure));
    expect(none.join(" ")).not.toContain("Re-marked");
  });

  it("wraps long lines inside the width", () => {
    const long = "word ".repeat(80).trim();
    const lines = buildAnswerLines(item({ parts: [], mark_scheme: [{ part_id: null, content: doc(long), marks: 5, guidance: null }], answers: [] }), { number: 1, mode: "teacher", width: 200 }, measure);
    for (const l of lines) expect(measure("regular", l.size, l.text) + l.indent).toBeLessThanOrEqual(200);
    expect(lines.length).toBeGreaterThan(5);
  });

  it("uses answers for multiple choice and says so when there is no mark scheme", () => {
    const mcq = texts(buildAnswerLines(item({ type: "multiple_choice", parts: [], mark_scheme: [], answers: [{ part_id: null, type: "mcq_key", value: "B" }] }), { number: 2, mode: "teacher", width: 400 }, measure));
    expect(mcq).toContain("Answer: B");
    expect(mcq.join(" ")).not.toContain("not available");
    const none = texts(buildAnswerLines(item({ mark_scheme: [], answers: [] }), { number: 2, mode: "teacher", width: 400 }, measure));
    expect(none).toContain("Mark scheme not available for this question.");
  });

  it("shortens pathological mark schemes", () => {
    const big = doc(...Array.from({ length: 400 }, (_, i) => `line ${i}`));
    const lines = buildAnswerLines(item({ parts: [], mark_scheme: [{ part_id: null, content: big, marks: 5, guidance: null }], answers: [] }), { number: 1, mode: "teacher", width: 400, maxLines: 50 }, measure);
    expect(lines.length).toBe(51);
    expect(lines[50]!.text).toContain("shortened");
  });
});

describe("buildAnswerLines (markscheme handout)", () => {
  it("numbers by position, has no re-mark note and keeps part marks when not re-marked", () => {
    const t = texts(buildAnswerLines(item(), { number: 4, mode: "markscheme", width: 500 }, measure));
    expect(t[0]).toBe("Question 4 [5 marks]");
    expect(t).toContain("(a) [2 marks]");
    expect(t.join(" ")).not.toContain("Answer / mark scheme");
  });

  it("drops the board's part marks and the re-mark note when the question was re-marked", () => {
    const t = texts(buildAnswerLines(item({ marks: 3, marks_override: 3 }), { number: 1, mode: "markscheme", width: 500 }, measure));
    expect(t[0]).toBe("Question 1 [3 marks]");
    expect(t).toContain("(a)");
    expect(t.join(" ")).not.toMatch(/Re-marked|\[2 marks\]/);
  });
});
