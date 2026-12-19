import { describe, expect, it } from "vitest";
import { generatePaper, type GenerateResult, type ShortfallCode } from "../index";
import { baseRequest, unit } from "./helpers";

const codes = (r: GenerateResult) => r.shortfall.map((s) => s.code);
const find = (r: GenerateResult, code: ShortfallCode, key?: string) =>
  r.shortfall.find((s) => s.code === code && (key === undefined || s.key === key));

const alg = { topicMarks: { alg: 1 }, topicPaths: { alg: "alg" }, primaryTopicIds: ["alg"] };
const geo = { topicMarks: { geo: 1 }, topicPaths: { geo: "geo" }, primaryTopicIds: ["geo"] };

describe("feasibility and shortfall report", () => {
  it("reports hard algebra shortfall: 30 marks requested, 12 available", () => {
    const pool = [
      ...[5, 5, 2].map((m, i) => unit(`h${i}`, m, { difficulty: "hard", ...alg })),
      unit("e-odd", 3, { difficulty: "easy", ...alg }),
      ...Array.from({ length: 20 }, (_, i) => unit(`m${i}`, 5, { difficulty: "medium", ...alg })),
      ...Array.from({ length: 20 }, (_, i) => unit(`e${i}`, 5, { difficulty: "easy", ...alg })),
    ];
    const r = generatePaper(pool, baseRequest({ targetMarks: 100, difficultyMix: { easy: 30, medium: 40, hard: 30 }, topics: { include: ["alg"], exclude: [] } }));
    const s = find(r, "DIFFICULTY_UNAVAILABLE", "hard")!;
    expect(s).toBeDefined();
    expect(s.requested).toBe(30);
    expect(s.available).toBe(12);
    expect(s.stage).toBe("feasibility");
    expect(s.message).toContain("12");
    expect(s.suggestions.map((x) => x.code)).toEqual(expect.arrayContaining(["CHANGE_DIFFICULTY_MIX", "LOWER_TOTAL", "ADD_TOPICS"]));
    expect(s.suggestions.find((x) => x.code === "CHANGE_DIFFICULTY_MIX")!.value).toBe(12);
    expect(s.suggestions.find((x) => x.code === "LOWER_TOTAL")!.value).toBe(40);
    expect(find(r, "DIFFICULTY_UNAVAILABLE", "easy")).toBeUndefined();
    // Best effort paper still respects the hard constraints and uses all hard marks.
    expect(r.totals.totalMarks).toBeLessThanOrEqual(100);
    expect(r.summary.difficulty.find((d) => d.key === "hard")!.marks).toBe(12);
  });

  it("reports a total shortfall with a lower-total suggestion and the filters that removed questions", () => {
    const pool = [unit("a", 5, { year: 2019 }), unit("b", 5, { year: 2020 }), unit("c", 5, { year: 2021 })];
    const r = generatePaper(pool, baseRequest({ targetMarks: 20, difficultyMix: "any", sources: { years: [2020, 2021] } }));
    const s = find(r, "TOTAL_MARKS_UNAVAILABLE")!;
    expect(s.requested).toBe(20);
    expect(s.available).toBe(10);
    expect(s.suggestions[0]).toMatchObject({ code: "LOWER_TOTAL", value: 10 });
    expect(s.suggestions.map((x) => x.code)).toContain("WIDEN_SOURCES");
    expect(find(r, "TOTAL_UNDER_TARGET")).toMatchObject({ stage: "result", requested: 20, available: 10 });
    expect(r.totals.totalMarks).toBe(10);
  });

  it("detects an exact total that no combination can reach and offers both fixes", () => {
    const pool = Array.from({ length: 12 }, (_, i) => unit(`q${i}`, 5));
    const r = generatePaper(pool, baseRequest({ targetMarks: 37, difficultyMix: "any" }));
    const s = find(r, "EXACT_TOTAL_UNREACHABLE")!;
    expect(s.available).toBe(35);
    expect(s.suggestions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "LOWER_TOTAL", value: 35 }),
        expect.objectContaining({ code: "ALLOW_OVER", value: 3 }),
      ]),
    );
    expect(r.totals.totalMarks).toBe(35);
    // Accepting the offered allowance produces 40 marks, never more.
    const over = generatePaper(pool, baseRequest({ targetMarks: 37, allowOverBy: 3, difficultyMix: "any" }));
    expect(over.totals.totalMarks).toBe(40);
    expect(over.totals.overBy).toBe(3);
    expect(find(over, "EXACT_TOTAL_UNREACHABLE")).toBeUndefined();
  });

  it("reports topic and type shortfalls", () => {
    const pool = [
      ...Array.from({ length: 10 }, (_, i) => unit(`a${i}`, 4, { ...alg, typeIds: ["structured"] })),
      unit("g1", 3, { ...geo, typeIds: ["multiple_choice"] }),
    ];
    const r = generatePaper(
      pool,
      baseRequest({ targetMarks: 40, difficultyMix: "any", topics: { include: ["alg", "geo"], exclude: [] }, typeMix: { multiple_choice: 50, structured: 50 } }),
    );
    expect(find(r, "TOPIC_UNAVAILABLE", "geo")).toMatchObject({ requested: 20, available: 3 });
    expect(find(r, "TOPIC_UNAVAILABLE", "alg")).toBeUndefined();
    expect(find(r, "TYPE_UNAVAILABLE", "multiple_choice")).toMatchObject({ requested: 20, available: 3 });
  });

  it("reports an empty pool with the reasons", () => {
    const pool = [unit("a", 5, { recentlyUsed: true }), unit("b", 5, { recentlyUsed: true })];
    const r = generatePaper(pool, baseRequest({ targetMarks: 10, difficultyMix: "any", excludePreviouslyUsed: true }));
    expect(codes(r)).toContain("EMPTY_POOL");
    expect(find(r, "EMPTY_POOL")!.suggestions.map((s) => s.code)).toContain("INCLUDE_USED");
    expect(r.items).toHaveLength(0);
  });

  it("reports question-count problems", () => {
    const pool = Array.from({ length: 4 }, (_, i) => unit(`q${i}`, 5));
    const few = generatePaper(pool, baseRequest({ targetMarks: 20, difficultyMix: "any", questionCount: { min: 6 } }));
    expect(find(few, "QUESTION_COUNT_UNAVAILABLE")).toMatchObject({ requested: 6, available: 4 });
    expect(find(few, "MIN_COUNT_NOT_MET")).toMatchObject({ requested: 6, available: 4 });
    const tooMany = generatePaper(pool, baseRequest({ targetMarks: 12, difficultyMix: "any", questionCount: { min: 3 } }));
    expect(find(tooMany, "MIN_COUNT_TOO_HIGH")).toMatchObject({ requested: 3, available: 15 });
    const tooFew = generatePaper(pool, baseRequest({ targetMarks: 20, difficultyMix: "any", questionCount: { max: 2 } }));
    expect(find(tooFew, "MAX_COUNT_TOO_LOW")).toMatchObject({ requested: 20, available: 10 });
    expect(tooFew.items.length).toBeLessThanOrEqual(2);
  });

  it("reports missing and over-target locked items", () => {
    const pool = [unit("a", 30), unit("b", 5)];
    const r = generatePaper(pool, baseRequest({ targetMarks: 20, difficultyMix: "any", lockedItems: ["a", "zzz"] }));
    expect(find(r, "LOCKED_ITEM_MISSING", "zzz")).toBeDefined();
    expect(find(r, "LOCKED_OVER_TARGET")).toMatchObject({ requested: 20, available: 30 });
    expect(r.items.map((i) => i.unitId)).toEqual(["a"]);
  });

  it("feasible requests have no shortfall", () => {
    const pool = Array.from({ length: 30 }, (_, i) => unit(`q${i}`, 1 + (i % 5), { difficulty: (["easy", "medium", "hard"] as const)[i % 3] }));
    const r = generatePaper(pool, baseRequest({ targetMarks: 30 }));
    expect(r.shortfall).toEqual([]);
    expect(r.totals.totalMarks).toBe(30);
  });
});
