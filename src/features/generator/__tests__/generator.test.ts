import { describe, expect, it } from "vitest";
import { generatePaper, type Shortfall } from "@/services/exam-engine";
import { nodePathsFromTree, summarisePool, toCandidateUnits, type EnginePoolRow } from "../pool";
import { BuilderInputSchema, fieldErrors, suggestedMinutes, toEngineRequest } from "../request";
import { explainAll, explainShortfall, fixesFrom } from "../shortfall";

const CH1 = "aaaaaaaa-0000-4000-8000-000000000001";
const CH2 = "aaaaaaaa-0000-4000-8000-000000000002";
const T11 = "aaaaaaaa-0000-4000-8000-000000000011";
const TYPE_MCQ = "6a3a0f80-9090-56cd-a850-696db104b5f9";
const TYPE_STR = "294b9250-525d-5c8d-ae0c-b77804eb2cca";
const SYL = "bbbbbbbb-0000-4000-8000-000000000001";

const label = (id: string) => id.replace(/-/g, "_");

function row(i: number, marks: number, extra: Partial<EnginePoolRow> = {}): EnginePoolRow {
  const chapter = i % 2 === 0 ? CH1 : CH2;
  return {
    question_id: `cccccccc-0000-4000-8000-${String(i).padStart(12, "0")}`,
    exam_paper_id: null,
    question_number: String(i),
    total_marks: marks,
    difficulty: ["easy", "medium", "hard"][i % 3]!,
    difficulty_rank: (i % 3) + 1,
    type_ids: [i % 4 === 0 ? TYPE_MCQ : TYPE_STR],
    topics: [{ id: chapter, path: label(chapter), primary: true }],
    content_hash: null,
    duplicate_of_id: null,
    year: 2021 + (i % 3),
    session_id: null,
    series: "May/Jun",
    paper_number: String(1 + (i % 2)),
    variant: "2",
    recently_used: i % 7 === 0,
    parts: [{ id: "x", parent_id: null, label: `${i}(a)`, marks, alone: true, type_id: null }],
    ...extra,
  };
}

const input = {
  syllabusId: SYL,
  title: "algebra practice",
  durationMinutes: 45,
  targetMarks: 30,
  mix: { easy: 30, medium: 40, hard: 30 },
};

describe("pool mapping", () => {
  it("builds whole-question units only, even when parts are selectable alone", () => {
    const units = toCandidateUnits([row(1, 4), row(2, 6)]);
    expect(units).toHaveLength(2);
    for (const u of units) {
      expect(u.partIds).toBeNull();
      expect(u.parentQuestionId).toBeNull();
      expect(u.id).toBe(u.questionId);
    }
    expect(units[0]!.primaryTopicIds).toEqual([CH2]);
    expect(units[0]!.topicPaths[CH2]).toBe(label(CH2));
  });

  it("skips rows without usable marks and duplicate rows; defaults odd difficulty", () => {
    const units = toCandidateUnits([row(1, 0), row(2, 3), row(2, 3), row(3, 2, { difficulty: "brutal" }), row(4, 2.5)]);
    expect(units.map((u) => u.marks)).toEqual([3, 2]);
    expect(units[1]!.difficulty).toBe("medium");
  });

  it("summarises the pool", () => {
    const s = summarisePool(toCandidateUnits([row(1, 4), row(2, 6), row(4, 1)]));
    expect(s.questions).toBe(3);
    expect(s.marks).toBe(11);
    expect(s.types[TYPE_MCQ]).toEqual({ questions: 1, marks: 1 });
  });

  it("builds ltree paths like the database trigger", () => {
    const paths = nodePathsFromTree([
      { id: CH1, parent_id: null },
      { id: T11, parent_id: CH1 },
    ]);
    expect(paths[CH1]).toBe(label(CH1));
    expect(paths[T11]).toBe(`${label(CH1)}.${label(T11)}`);
  });
});

describe("builder request", () => {
  it("validates and fills defaults", () => {
    const v = BuilderInputSchema.parse(input);
    expect(v.allowOverBy).toBe(0);
    expect(v.types).toEqual([]);
    expect(v.seed).toBeNull();
    expect(v.ordering).toBe("progressive");
  });

  it("rejects a mix that doesn't add up and explains it plainly", () => {
    const r = BuilderInputSchema.safeParse({ ...input, mix: { easy: 30, medium: 30, hard: 30 } });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error).mix).toBe("easy + medium + hard is 90%. make it 100%.");
  });

  it("rejects a topic that is both in and skipped, and silly numbers", () => {
    expect(BuilderInputSchema.safeParse({ ...input, include: [CH1], exclude: [CH1] }).success).toBe(false);
    expect(BuilderInputSchema.safeParse({ ...input, targetMarks: 0 }).success).toBe(false);
    expect(BuilderInputSchema.safeParse({ ...input, durationMinutes: 2.5 }).success).toBe(false);
    expect(BuilderInputSchema.safeParse({ ...input, title: "   " }).success).toBe(false);
  });

  it("maps to an engine request with whole questions only", () => {
    const v = BuilderInputSchema.parse({ ...input, years: [2023, 2021, 2023], papers: ["4", "2"], avoidUsed: true });
    const r = toEngineRequest(v, "dddddddd-0000-4000-8000-000000000001", 42);
    expect(r.allowParts).toBe(false);
    expect(r.sources).toEqual({ years: [2021, 2023], paperNumbers: ["2", "4"] });
    expect(r.excludePreviouslyUsed).toBe(true);
    expect(r.seed).toBe(42);
    expect(toEngineRequest(BuilderInputSchema.parse(input), "v", 1).sources).toBeUndefined();
  });

  it("suggests a sensible time", () => {
    expect(suggestedMinutes(40)).toBe(50);
    expect(suggestedMinutes(1)).toBe(5);
    expect(suggestedMinutes(1000)).toBe(480);
  });

  it("runs end to end with the engine and never goes over the target", () => {
    const pool = toCandidateUnits(Array.from({ length: 40 }, (_, i) => row(i + 1, 1 + ((i * 7) % 9))));
    const req = toEngineRequest(BuilderInputSchema.parse(input), "v", 7);
    const res = generatePaper(pool, req);
    expect(res.totals.totalMarks).toBeLessThanOrEqual(30);
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.items.every((i) => i.partIds === null)).toBe(true);
    // deterministic
    expect(generatePaper(pool, req).items.map((i) => i.questionId)).toEqual(res.items.map((i) => i.questionId));
  });
});

describe("shortfall in plain words", () => {
  const base: Omit<Shortfall, "code" | "scope" | "requested" | "available" | "message" | "suggestions"> = { stage: "feasibility" };

  it("explains totals and difficulty with numbers", () => {
    expect(
      explainShortfall({ ...base, code: "TOTAL_MARKS_UNAVAILABLE", scope: "total", requested: 60, available: 34, message: "", suggestions: [] }),
    ).toBe("you asked for 60 marks, but only 34 marks of questions match your settings.");
    expect(
      explainShortfall({ ...base, code: "DIFFICULTY_UNAVAILABLE", scope: "difficulty", key: "hard", requested: 12, available: 1, message: "", suggestions: [] }),
    ).toBe("your mix needs 12 marks of hard questions, but only 1 mark of them match.");
  });

  it("names topics and types", () => {
    const names = { topic: (id: string) => (id === CH1 ? "Number" : undefined), type: () => "Multiple choice" };
    expect(
      explainShortfall({ ...base, code: "TOPIC_UNAVAILABLE", scope: "topic", key: CH1, requested: 10, available: 4, message: "", suggestions: [] }, names),
    ).toContain("“Number”");
    expect(
      explainShortfall({ ...base, code: "TYPE_UNAVAILABLE", scope: "type", key: TYPE_MCQ, requested: 10, available: 4, message: "", suggestions: [] }, names),
    ).toContain("multiple choice questions");
  });

  it("dedupes and maps suggestions to fixes the builder has", () => {
    const list: Shortfall[] = [
      {
        ...base,
        code: "TOTAL_MARKS_UNAVAILABLE",
        scope: "total",
        requested: 60,
        available: 34,
        message: "",
        suggestions: [
          { code: "LOWER_TOTAL", message: "", value: 34 },
          { code: "WIDEN_SOURCES", message: "" },
          { code: "INCLUDE_USED", message: "" },
          { code: "ALLOW_PARTS", message: "" },
        ],
      },
      { ...base, stage: "result", code: "TOTAL_UNDER_TARGET", scope: "total", requested: 60, available: 33, message: "", suggestions: [{ code: "LOWER_TOTAL", message: "", value: 33 }] },
      { ...base, code: "EXACT_TOTAL_UNREACHABLE", scope: "total", requested: 60, available: 59, message: "", suggestions: [{ code: "ALLOW_OVER", message: "", value: 2 }] },
    ];
    const fixes = fixesFrom(list, { targetMarks: 60, allowOverBy: 0, mixIsAny: false, hasTopicFilter: false, hasTypeFilter: false, hasSourceFilter: true, avoidUsed: true });
    expect(fixes.map((f) => f.kind)).toEqual(["lowerTotal", "allSources", "includeUsed", "allowOver"]);
    expect(fixes[0]).toMatchObject({ marks: 34, label: "make it 34 marks" });
    expect(explainAll([list[0]!, list[0]!])).toHaveLength(1);
    // nothing to widen when there is no filter
    expect(fixesFrom(list, { targetMarks: 60, allowOverBy: 0, mixIsAny: true, hasTopicFilter: false, hasTypeFilter: false, hasSourceFilter: false, avoidUsed: false }).map((f) => f.kind)).toEqual(["lowerTotal", "allowOver"]);
  });
});
