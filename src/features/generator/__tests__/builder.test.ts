import { describe, expect, it } from "vitest";
import { generatePaper } from "@/services/exam-engine";
import { available, estimate, expandTopics, filterLite, filtersFrom, toLitePool, yearsNewestFirst, type EstimateInput } from "../estimate";
import { nodePathsFromTree, toCandidateUnits, type EnginePoolRow } from "../pool";
import {
  BuilderInputSchema,
  HARDEST_MIX,
  PickedInputSchema,
  effectiveFilters,
  fieldErrors,
  isShortResult,
  sessionLabel,
  toEngineRequest,
} from "../request";
import { fixesFrom } from "../shortfall";
import {
  buildTreeIndex,
  computeStates,
  countByNode,
  cover,
  describeSelection,
  filterToChecked,
  nodeState,
  searchTree,
  selectAll,
  selectionToFilter,
  toggleNode,
  type TreeInput,
} from "../tree";

const SYL = "bbbbbbbb-0000-4000-8000-000000000001";
const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TYPE_A = "6a3a0f80-9090-56cd-a850-696db104b5f9";
const TYPE_B = "294b9250-525d-5c8d-ae0c-b77804eb2cca";

// chapter 1 (a, b), chapter 2 (c), chapter 3 (no kids)
const CH1 = id(1);
const A = id(11);
const B = id(12);
const CH2 = id(2);
const C = id(21);
const CH3 = id(3);
const node = (i: string, parent: string | null, title: string, depth: number, questions = 5): TreeInput => ({ id: i, parent_id: parent, code: null, title, questions, depth });
const NODES: TreeInput[] = [
  node(CH1, null, "Number", 0),
  node(A, CH1, "Fractions", 1),
  node(B, CH1, "Decimals", 1),
  node(CH2, null, "Algebra", 0),
  node(C, CH2, "Equations", 1),
  node(CH3, null, "Geometry", 0),
];
const label = (x: string) => x.replace(/-/g, "_");
const pathOf = nodePathsFromTree(NODES);

describe("topic tree selection", () => {
  const ix = buildTreeIndex(NODES);

  it("ticking a parent ticks every child, and a child alone leaves the parent partly ticked", () => {
    const all = toggleNode(ix, new Set(), CH1);
    expect([...all].sort()).toEqual([A, B, CH1].sort());
    const one = toggleNode(ix, new Set(), A);
    expect(nodeState(ix, one, A)).toBe("on");
    expect(nodeState(ix, one, B)).toBe("off");
    expect(nodeState(ix, one, CH1)).toBe("partial");
    expect(computeStates(ix, one).get(CH1)).toBe("partial");
    expect(computeStates(ix, one).get(CH2)).toBe("off");
  });

  it("ticking the last child ticks the parent; unticking a child unticks the parent", () => {
    let s = toggleNode(ix, new Set(), A);
    s = toggleNode(ix, s, B);
    expect(s.has(CH1)).toBe(true);
    s = toggleNode(ix, s, A);
    expect(s.has(CH1)).toBe(false);
    expect(s.has(B)).toBe(true);
    // unticking the parent clears everything under it
    expect(toggleNode(ix, toggleNode(ix, new Set(), CH1), CH1).size).toBe(0);
  });

  it("ignores ids that aren't in the tree", () => {
    expect(toggleNode(ix, new Set([A]), "nope")).toEqual(new Set([A]));
  });

  it("turns ticks into the smallest include list, and 'everything' into no filter", () => {
    expect(cover(ix, toggleNode(ix, new Set(), CH1))).toEqual([CH1]);
    expect(selectionToFilter(ix, toggleNode(ix, new Set(), A), "include")).toEqual({ include: [A], exclude: [] });
    const mixed = toggleNode(ix, toggleNode(ix, new Set(), CH1), C);
    // C is the only child of Algebra, so ticking it ticks Algebra
    expect(selectionToFilter(ix, mixed, "include").include.sort()).toEqual([CH1, CH2].sort());
    expect(selectionToFilter(ix, new Set(), "include")).toEqual({ include: [], exclude: [] });
    expect(selectionToFilter(ix, selectAll(ix), "include")).toEqual({ include: [], exclude: [] });
  });

  it("exclude mode sends the ticks as the skip list", () => {
    expect(selectionToFilter(ix, toggleNode(ix, new Set(), B), "exclude")).toEqual({ include: [], exclude: [B] });
    expect(selectionToFilter(ix, new Set(), "exclude")).toEqual({ include: [], exclude: [] });
    expect(describeSelection(ix, toggleNode(ix, new Set(), B), "exclude")).toBe("everything except decimals");
    expect(describeSelection(ix, toggleNode(ix, new Set(), CH2), "include")).toBe("algebra");
    expect(describeSelection(ix, new Set(), "include")).toBe("everything");
  });

  it("rebuilds ticks from a list", () => {
    expect([...filterToChecked(ix, [CH1, "ghost"])].sort()).toEqual([A, B, CH1].sort());
  });

  it("searches titles and keeps the parents of a match visible and open", () => {
    const r = searchTree(ix, "  DECI ")!;
    expect([...r.matches]).toEqual([B]);
    expect([...r.visible].sort()).toEqual([B, CH1].sort());
    expect([...r.open]).toEqual([CH1]);
    expect(searchTree(ix, "   ")).toBeNull();
    expect(searchTree(ix, "zzz")!.visible.size).toBe(0);
  });

  it("counts a question under every node above its topic, once", () => {
    const counts = countByNode(ix, [[ix.indexOf.get(A)!, ix.indexOf.get(B)!], [ix.indexOf.get(C)!], [ix.indexOf.get(A)!]]);
    expect(counts.get(A)).toBe(2);
    expect(counts.get(B)).toBe(1);
    expect(counts.get(CH1)).toBe(2); // two questions, not three tags
    expect(counts.get(CH2)).toBe(1);
    expect(counts.get(CH3)).toBeUndefined();
  });

  it("a node whose parent is missing is a root", () => {
    const odd = buildTreeIndex([node(A, "ghost", "Orphan", 1)]);
    expect(odd.roots).toEqual([A]);
  });
});

function row(i: number, marks: number, over: Partial<EnginePoolRow> = {}): EnginePoolRow {
  const topic = [A, B, C, CH3][i % 4]!;
  return {
    question_id: id(1000 + i),
    exam_paper_id: null,
    question_number: String(i),
    total_marks: marks,
    difficulty: ["easy", "medium", "hard"][i % 3]!,
    difficulty_rank: (i % 3) + 1,
    type_ids: [i % 2 ? TYPE_A : TYPE_B],
    topics: [{ id: topic, path: pathOf[topic]!, primary: true }],
    content_hash: null,
    duplicate_of_id: null,
    year: 2020 + (i % 5),
    session_id: null,
    series: ["May/Jun", "Oct/Nov", "Feb/Mar"][i % 3]!,
    paper_number: String(1 + (i % 2)),
    variant: "2",
    recently_used: i % 7 === 0,
    parts: [],
    ...over,
  };
}
const ROWS = Array.from({ length: 90 }, (_, i) => row(i + 1, 1 + ((i * 5) % 7)));
const ix = buildTreeIndex(NODES);
const lite = toLitePool(ROWS, ix.indexOf, [TYPE_A, TYPE_B]);
const none = { include: [] as string[], exclude: [] as string[], typeIds: [] as string[], years: [] as number[], sessions: [] as string[], papers: [] as string[], avoidUsed: false };

describe("session names", () => {
  it("maps the boards' different spellings to one set", () => {
    expect(sessionLabel("May/June")).toBe("May/Jun");
    expect(sessionLabel("Jun")).toBe("May/Jun");
    expect(sessionLabel("October/November")).toBe("Oct/Nov");
    expect(sessionLabel("Feb/March")).toBe("Feb/Mar");
    expect(sessionLabel("January")).toBe("Jan");
    expect(sessionLabel("Winter")).toBe("Winter");
    expect(sessionLabel(null)).toBeNull();
    expect(sessionLabel("  ")).toBeNull();
  });
});

describe("live estimate", () => {
  const everything = filterLite(lite, filtersFrom(lite, ix, none));

  it("packs the pool and skips rows without usable marks", () => {
    const small = toLitePool([row(1, 4), row(2, 0), row(3, 2.5), row(1, 4)], ix.indexOf, [TYPE_A, TYPE_B]);
    expect(small.q).toHaveLength(1);
    expect(yearsNewestFirst(lite)).toEqual([2024, 2023, 2022, 2021, 2020]);
    expect([...lite.sessions].sort()).toEqual(["Feb/Mar", "May/Jun", "Oct/Nov"]);
  });

  it("selecting a subtopic really narrows the pool, and a chapter takes its subtopics too", () => {
    const sub = filterLite(lite, filtersFrom(lite, ix, { ...none, include: [A] }));
    const chapter = filterLite(lite, filtersFrom(lite, ix, { ...none, include: [CH1] }));
    const expectA = ROWS.filter((r) => r.topics![0]!.id === A).length;
    const expectCh1 = ROWS.filter((r) => [A, B].includes(r.topics![0]!.id)).length;
    expect(sub).toHaveLength(expectA);
    expect(chapter).toHaveLength(expectCh1);
    expect(sub.length).toBeLessThan(chapter.length);
    expect(chapter.length).toBeLessThan(everything.length);
    expect(expandTopics(ix, [CH1]).size).toBe(3);
  });

  it("matches what the engine does for the same include", () => {
    const units = toCandidateUnits(ROWS);
    const res = generatePaper(
      units,
      { syllabusVersionId: "v", title: "t", durationMinutes: 60, targetMarks: 9999 > 2000 ? 2000 : 9999, difficultyMix: "any", topics: { include: [A], exclude: [] }, seed: 1 },
      { nodePaths: pathOf },
    );
    const sub = filterLite(lite, filtersFrom(lite, ix, { ...none, include: [A] }));
    expect(res.items.length).toBe(sub.length);
  });

  it("excludes on the main topics", () => {
    const rest = filterLite(lite, filtersFrom(lite, ix, { ...none, exclude: [CH1] }));
    expect(rest.length).toBe(ROWS.filter((r) => ![A, B].includes(r.topics![0]!.id)).length);
  });

  it("filters by year, session, paper, type and used", () => {
    expect(filterLite(lite, filtersFrom(lite, ix, { ...none, years: [2024] })).every((q) => q[3] === 2024)).toBe(true);
    const may = filterLite(lite, filtersFrom(lite, ix, { ...none, sessions: ["May/Jun"] }));
    expect(may.length).toBe(ROWS.filter((r) => r.series === "May/Jun").length);
    expect(filterLite(lite, filtersFrom(lite, ix, { ...none, papers: ["2"] })).length).toBe(ROWS.filter((r) => r.paper_number === "2").length);
    expect(filterLite(lite, filtersFrom(lite, ix, { ...none, typeIds: [TYPE_A] })).length).toBe(ROWS.filter((r) => r.type_ids![0] === TYPE_A).length);
    expect(filterLite(lite, filtersFrom(lite, ix, { ...none, avoidUsed: true })).length).toBe(ROWS.filter((r) => !r.recently_used).length);
    // a value the pool doesn't have matches nothing
    expect(filterLite(lite, filtersFrom(lite, ix, { ...none, sessions: ["Jan"] }))).toHaveLength(0);
    expect(filterLite(lite, filtersFrom(lite, ix, { ...none, include: ["ghost"] }))).toHaveLength(0);
  });

  it("recent only keeps the newest three years unless years are picked", () => {
    const recent = filterLite(lite, filtersFrom(lite, ix, { ...none, recentOnly: true }));
    expect(new Set(recent.map((q) => q[3]))).toEqual(new Set([2024, 2023, 2022]));
    const picked = filterLite(lite, filtersFrom(lite, ix, { ...none, years: [2020], recentOnly: true }));
    expect(new Set(picked.map((q) => q[3]))).toEqual(new Set([2020]));
  });

  const base: EstimateInput = { kind: "exam", method: "marks", targetMarks: 40, questionCount: null, mix: "any" };

  it("by marks: rough question count, marks and time", () => {
    const e = estimate(everything, base);
    expect(e.marks).toBe(40);
    expect(e.enough).toBe(true);
    expect(e.questions).toBeGreaterThan(5);
    expect(e.minutes).toBe(50);
  });

  it("says when the bank can't cover the marks or the difficulty mix", () => {
    const tiny = filterLite(lite, filtersFrom(lite, ix, { ...none, include: [A], years: [2024] }));
    const e = estimate(tiny, { ...base, targetMarks: 400 });
    expect(e.enough).toBe(false);
    expect(e.reason).toMatch(/you asked for 400 marks, but only \d+ marks? of questions match/);
    const hardOnly = filterLite(lite, filtersFrom(lite, ix, none)).filter((q) => q[1] === 0);
    const m = estimate(hardOnly, { ...base, targetMarks: 40, mix: { easy: 0, medium: 0, hard: 100 } });
    expect(m.enough).toBe(false);
    expect(m.reason).toMatch(/hard/);
    expect(estimate([], base)).toMatchObject({ enough: false, questions: 0, marks: 0, minutes: 0 });
  });

  it("quick random: the number asked for, capped by what matches", () => {
    const q = estimate(everything, { ...base, method: "quick", questionCount: 12, targetMarks: null });
    expect(q.questions).toBe(12);
    expect(q.marks).toBeGreaterThan(12);
    const over = estimate(everything.slice(0, 5), { ...base, method: "quick", questionCount: 12, targetMarks: null });
    expect(over.questions).toBe(5);
    expect(over.enough).toBe(false);
    expect(over.reason).toBe("you asked for 12 questions, but only 5 match.");
  });

  it("available() splits marks by difficulty", () => {
    const a = available(everything);
    expect(a.questions).toBe(90);
    expect(a.byDifficulty.easy + a.byDifficulty.medium + a.byDifficulty.hard).toBe(a.marks);
  });
});

const exam = { syllabusId: SYL, title: "t", durationMinutes: 45, targetMarks: 30, mix: "any" as const };

describe("request: worksheet and methods", () => {
  it("defaults to an exam paper by total marks", () => {
    const v = BuilderInputSchema.parse(exam);
    expect(v.kind).toBe("exam");
    expect(v.method).toBe("marks");
    expect(v.spread).toBe("balanced");
    expect(v.sessions).toEqual([]);
    expect(v.questionCount).toBeNull();
  });

  it("an exam needs a time and (unless quick) marks", () => {
    expect(BuilderInputSchema.safeParse({ ...exam, durationMinutes: null }).success).toBe(false);
    const r = BuilderInputSchema.safeParse({ ...exam, targetMarks: null });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error).targetMarks).toBe("enter the total marks.");
  });

  it("a worksheet needs neither time nor marks when you give a question count", () => {
    const v = BuilderInputSchema.parse({ syllabusId: SYL, title: "w", kind: "worksheet", method: "quick", questionCount: 10, mix: "any" });
    expect(v.durationMinutes).toBeNull();
    expect(v.targetMarks).toBeNull();
    const none = BuilderInputSchema.safeParse({ syllabusId: SYL, title: "w", kind: "worksheet", method: "quick", mix: "any" });
    expect(none.success).toBe(false);
    if (!none.success) expect(fieldErrors(none.error).questionCount).toBe("enter how many questions.");
  });

  it("a worksheet by marks still needs a rough total, and says so", () => {
    const r = BuilderInputSchema.safeParse({ syllabusId: SYL, title: "w", kind: "worksheet", mix: "any" });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error).targetMarks).toBe("enter roughly how many marks.");
    expect(BuilderInputSchema.safeParse({ syllabusId: SYL, title: "w", kind: "worksheet", mix: "any", targetMarks: 25 }).success).toBe(true);
  });

  it("a difficulty-mix build needs an actual mix, and question counts stay sane", () => {
    expect(BuilderInputSchema.safeParse({ ...exam, method: "mix" }).success).toBe(false);
    expect(BuilderInputSchema.safeParse({ ...exam, method: "mix", mix: { easy: 20, medium: 50, hard: 30 } }).success).toBe(true);
    const q = { syllabusId: SYL, title: "w", kind: "worksheet", method: "quick", mix: "any" };
    expect(BuilderInputSchema.safeParse({ ...q, questionCount: 0 }).success).toBe(false);
    expect(BuilderInputSchema.safeParse({ ...q, questionCount: 61 }).success).toBe(false);
    expect(BuilderInputSchema.safeParse({ ...q, questionCount: 2.5 }).success).toBe(false);
    expect(BuilderInputSchema.safeParse({ ...exam, kind: "poster" }).success).toBe(false);
  });
});

describe("request: engine mapping", () => {
  it("quick random asks the engine for exactly N whole questions near N x average marks", () => {
    const v = BuilderInputSchema.parse({ syllabusId: SYL, title: "w", kind: "worksheet", method: "quick", questionCount: 10, mix: "any" });
    const r = toEngineRequest(v, "ver", 3, { avgMarks: 4.2, yearsNewestFirst: [2024, 2023] });
    expect(r.questionCount).toEqual({ min: 10, max: 10 });
    expect(r.targetMarks).toBe(42);
    expect(r.allowParts).toBe(false);
    expect(r.durationMinutes).toBe(50); // worksheet: not asked, derived for the engine only
  });

  it("hardest first leans the mix to hard; recent only keeps the newest years", () => {
    const hard = BuilderInputSchema.parse({ syllabusId: SYL, title: "w", kind: "worksheet", method: "quick", questionCount: 8, spread: "hardest", mix: "any" });
    expect(toEngineRequest(hard, "v", 1).difficultyMix).toEqual(HARDEST_MIX);
    const recent = BuilderInputSchema.parse({ syllabusId: SYL, title: "w", kind: "worksheet", method: "quick", questionCount: 8, spread: "recent", mix: "any" });
    const ctx = { avgMarks: 3, yearsNewestFirst: [2025, 2024, 2023, 2022, 2021] };
    expect(toEngineRequest(recent, "v", 1, ctx).sources).toEqual({ years: [2023, 2024, 2025] });
    expect(effectiveFilters({ ...recent, years: [2019] }, ctx).years).toEqual([2019]);
    // the spread only matters for quick random
    const marks = BuilderInputSchema.parse({ ...exam, spread: "hardest" });
    expect(toEngineRequest(marks, "v", 1).difficultyMix).toBe("any");
    expect(toEngineRequest(marks, "v", 1).questionCount).toBeUndefined();
  });

  it("keeps by-marks requests as they were", () => {
    const v = BuilderInputSchema.parse({ ...exam, allowOverBy: 3, years: [2022, 2021] });
    const r = toEngineRequest(v, "v", 9);
    expect(r.targetMarks).toBe(30);
    expect(r.allowOverBy).toBe(3);
    expect(r.sources).toEqual({ years: [2021, 2022] });
    expect(r.durationMinutes).toBe(45);
  });

  it("builds N questions end to end, in every spread", () => {
    const units = toCandidateUnits(ROWS);
    const avg = available(filterLite(lite, filtersFrom(lite, ix, none))).avgMarks;
    for (const spread of ["balanced", "hardest", "recent"] as const) {
      const v = BuilderInputSchema.parse({ syllabusId: SYL, title: "w", kind: "worksheet", method: "quick", questionCount: 12, spread, mix: "any" });
      const res = generatePaper(units, toEngineRequest(v, "v", 5, { avgMarks: avg, yearsNewestFirst: yearsNewestFirst(lite) }), { nodePaths: pathOf });
      expect(res.items).toHaveLength(12);
      expect(isShortResult(v, res.totals.totalMarks, res.items.length)).toBe(false);
    }
  });

  it("only the chosen subtopic's questions come back", () => {
    const v = BuilderInputSchema.parse({ ...exam, targetMarks: 20, include: [A] });
    const res = generatePaper(toCandidateUnits(ROWS), toEngineRequest(v, "v", 2), { nodePaths: pathOf });
    const chosen = new Set(res.items.map((i) => i.questionId));
    expect(chosen.size).toBeGreaterThan(0);
    for (const r of ROWS) if (chosen.has(r.question_id)) expect(r.topics![0]!.id).toBe(A);
  });
});

describe("short results", () => {
  const exam = { kind: "exam", method: "marks", targetMarks: 40, questionCount: null } as const;
  it("exam: any shortfall in marks; worksheet: under 80% of the rough total; quick: fewer questions", () => {
    expect(isShortResult(exam, 39, 8)).toBe(true);
    expect(isShortResult(exam, 40, 8)).toBe(false);
    expect(isShortResult({ ...exam, kind: "worksheet" }, 32, 8)).toBe(false);
    expect(isShortResult({ ...exam, kind: "worksheet" }, 31, 8)).toBe(true);
    expect(isShortResult({ kind: "worksheet", method: "quick", targetMarks: null, questionCount: 10 }, 20, 9)).toBe(true);
    expect(isShortResult({ kind: "worksheet", method: "quick", targetMarks: null, questionCount: 10 }, 20, 10)).toBe(false);
    expect(isShortResult(exam, 0, 0)).toBe(true);
  });

  it("a how-many-questions build offers 'fewer questions', not a lower total", () => {
    const list = [
      {
        code: "TOTAL_MARKS_UNAVAILABLE" as const,
        stage: "feasibility" as const,
        scope: "total" as const,
        requested: 60,
        available: 34,
        message: "",
        suggestions: [
          { code: "LOWER_TOTAL" as const, message: "", value: 34 },
          { code: "ALLOW_OVER" as const, message: "", value: 2 },
        ],
      },
    ];
    const cur = { targetMarks: 60, allowOverBy: 0, mixIsAny: true, hasTopicFilter: false, hasTypeFilter: false, hasSourceFilter: false, avoidUsed: false };
    const fixes = fixesFrom(list, { ...cur, questions: { asked: 15, got: 9 } });
    expect(fixes).toEqual([{ kind: "fewerQuestions", count: 9, label: "make it 9 questions" }]);
    expect(fixesFrom(list, { ...cur, questions: { asked: 15, got: 0 } })).toEqual([]);
  });
});

describe("picked papers", () => {
  const ok = { syllabusId: SYL, title: "my pick", questionIds: [id(1), id(2)], durationMinutes: 40 };
  it("validates", () => {
    expect(PickedInputSchema.parse(ok)).toMatchObject({ kind: "exam", mode: "pick" });
    expect(PickedInputSchema.safeParse({ ...ok, questionIds: [] }).success).toBe(false);
    expect(PickedInputSchema.safeParse({ ...ok, questionIds: [id(1), id(1)] }).success).toBe(false);
    expect(PickedInputSchema.safeParse({ ...ok, questionIds: ["nope"] }).success).toBe(false);
    expect(PickedInputSchema.safeParse({ ...ok, questionIds: Array.from({ length: 151 }, (_, i) => id(i + 1)) }).success).toBe(false);
    expect(PickedInputSchema.safeParse({ ...ok, durationMinutes: null }).success).toBe(false);
    expect(PickedInputSchema.safeParse({ ...ok, durationMinutes: null, kind: "worksheet" }).success).toBe(true);
  });
});

import { comparePick, haystack, queryPick, sourceLabel, toPickRows, totalMarks } from "../pick";

describe("pick list", () => {
  const meta = ROWS.map((r) => ({ id: r.question_id, number: r.question_number, sessionId: `s-${r.year}-${r.series}`, variant: r.variant }));
  const rows = toPickRows(lite, meta);
  const names = { type: (i: number) => (i === 0 ? "multiple choice" : "structured"), topic: (t: number) => ix.nodes[t]?.title };
  const hay = rows.map((r) => haystack(r, names));
  const q = (over: Partial<Parameters<typeof queryPick>[3]> = {}) =>
    queryPick(rows, lite, hay, { filters: filtersFrom(lite, ix, none), difficulties: new Set(), text: "", source: null, ...over });

  it("carries ids, source and topics", () => {
    expect(rows).toHaveLength(90);
    expect(rows[0]).toMatchObject({ id: ROWS[0]!.question_id, number: "1", year: 2021, session: "Oct/Nov", paper: "2" });
    expect(sourceLabel(rows[0]!)).toBe("2021 Oct/Nov · paper 2 (v2)");
  });

  it("lists newest first, with question numbers in order", () => {
    const list = q();
    expect(list[0]!.year).toBe(2024);
    const same = list.filter((r) => r.year === 2024 && r.session === list[0]!.session && r.paper === list[0]!.paper);
    const nums = same.map((r) => Number(r.number));
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
    expect(comparePick({ ...rows[0]!, number: "2" }, { ...rows[0]!, number: "10" })).toBeLessThan(0);
  });

  it("applies the same filters as the estimate, plus difficulty", () => {
    expect(q({ filters: filtersFrom(lite, ix, { ...none, include: [A] }) }).every((r) => r.tags.includes(ix.indexOf.get(A)!))).toBe(true);
    expect(q({ difficulties: new Set(["hard"]) }).every((r) => r.difficulty === "hard")).toBe(true);
    const ys = q({ filters: filtersFrom(lite, ix, { ...none, years: [2022], sessions: ["May/Jun"] }) });
    expect(ys.every((r) => r.year === 2022 && r.session === "May/Jun")).toBe(true);
  });

  it("searches year, session, paper, question number, marks, type and topic names (every word must match)", () => {
    expect(q({ text: "2023" }).every((r) => r.year === 2023)).toBe(true);
    expect(q({ text: "fractions" }).length).toBe(rows.filter((r) => r.tags.includes(ix.indexOf.get(A)!)).length);
    expect(q({ text: "2023 may/jun p2" }).every((r) => r.year === 2023 && r.session === "May/Jun" && r.paper === "2")).toBe(true);
    expect(q({ text: "q7" }).every((r) => r.number!.startsWith("7"))).toBe(true);
    expect(q({ text: "hard structured" }).every((r) => r.difficulty === "hard" && r.type === 1)).toBe(true);
    expect(q({ text: "zzzz" })).toHaveLength(0);
    expect(q({ text: "   " }).length).toBe(90);
  });

  it("yearwise: one past paper", () => {
    const first = rows[3]!;
    const list = q({ source: { year: first.year, sessionId: first.sessionId, paper: first.paper, variant: first.variant } });
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((r) => r.year === first.year && r.sessionId === first.sessionId && r.paper === first.paper)).toBe(true);
  });

  it("adds up marks of the ticked questions", () => {
    expect(totalMarks(rows, [rows[0]!.id, rows[1]!.id, "ghost"])).toBe(rows[0]!.marks + rows[1]!.marks);
  });
});
