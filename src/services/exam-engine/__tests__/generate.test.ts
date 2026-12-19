import { describe, expect, it } from "vitest";
import { Rng } from "../rng";
import { ENGINE_VERSION, EngineRequestError, defaultSeed, generatePaper, parseRequest } from "../index";
import { baseRequest, makePool, unit } from "./helpers";

describe("generatePaper", () => {
  const { pool, tree } = makePool(new Rng(99), { questions: 300 });

  it("returns a complete result with version, seed, totals and summaries", () => {
    const r = generatePaper(pool, baseRequest({ seed: 123 }));
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(r.seed).toBe(123);
    expect(r.totals.totalMarks).toBe(80);
    expect(r.totals.underBy).toBe(0);
    expect(r.summary.difficulty.map((d) => d.targetMarks)).toEqual([24, 32, 24]);
    expect(r.summary.difficulty.reduce((a, d) => a + d.marks, 0)).toBe(80);
    expect(r.summary.topics.map((t) => t.key)).toEqual(tree.chapters);
    expect(r.summary.topics.reduce((a, t) => a + t.marks, 0) + r.summary.unassignedTopicMarks).toBeCloseTo(80, 6);
    expect(r.summary.types.reduce((a, t) => a + t.marks, 0)).toBe(80);
    expect(r.stats.pool.input).toBe(pool.length);
    // suggested time: duration × marks / total
    for (const i of r.items) expect(Math.abs(i.suggestedMinutes - (90 * i.marks) / 80)).toBeLessThanOrEqual(0.0501);
  });

  it("rejects invalid requests", () => {
    expect(() => generatePaper(pool, { ...baseRequest(), targetMarks: 0 })).toThrow(EngineRequestError);
  });

  it("derives a reproducible seed when none is given", () => {
    const req = baseRequest({ seed: undefined });
    const a = generatePaper(pool, req);
    const b = generatePaper(pool, req);
    expect(a.seed).toBe(defaultSeed(parseRequest(req)));
    expect(a).toEqual(b);
  });

  it("does not depend on the order of the pool", () => {
    const shuffled = new Rng(4).shuffle(pool.slice());
    expect(generatePaper(shuffled, baseRequest({ seed: 8 })).items).toEqual(generatePaper(pool, baseRequest({ seed: 8 })).items);
  });

  it("keeps locked items and fills the remaining marks around them", () => {
    const locked = pool.filter((u) => u.partIds === null).slice(0, 3).map((u) => u.id);
    const r = generatePaper(pool, baseRequest({ lockedItems: locked, seed: 3 }));
    for (const id of locked) expect(r.items.find((i) => i.unitId === id)?.locked).toBe(true);
    expect(r.items.filter((i) => i.locked)).toHaveLength(3);
    expect(r.totals.totalMarks).toBe(80);
  });

  it("orders progressively: multiple choice first, then easy → hard", () => {
    const r = generatePaper(pool, baseRequest({ seed: 5, ordering: "progressive" }));
    const key = r.items.map((i) => [i.typeId === "multiple_choice" ? 0 : 1, { easy: 1, medium: 2, hard: 3 }[i.difficulty]] as const);
    for (let k = 1; k < key.length; k++) {
      const [a0, a1] = key[k - 1]!;
      const [b0, b1] = key[k]!;
      expect(a0 < b0 || (a0 === b0 && a1 <= b1)).toBe(true);
    }
  });

  it("orders by topic and by type", () => {
    const include = tree.chapters.slice(0, 3);
    const t = generatePaper(pool, baseRequest({ seed: 6, ordering: "by_topic", topics: { include, exclude: [] } }));
    const chapterIdx = t.items.map((i) => Math.min(...i.topicIds.map((id) => include.indexOf(id.split("-")[0]!)).filter((x) => x >= 0)));
    // Each item's main chapter is non-decreasing (main = most marks; here most items have one topic).
    const mains = t.items.map((i, k) => (i.topicIds.length === 1 ? chapterIdx[k]! : null)).filter((x) => x !== null);
    expect(mains).toEqual([...mains].sort((a, b) => a - b));

    const types = ["structured", "short_answer", "multiple_choice"];
    const y = generatePaper(pool, baseRequest({ seed: 6, ordering: "by_type", questionTypes: types }));
    const idx = y.items.map((i) => types.indexOf(i.typeId!));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
  });

  it("random ordering is seeded", () => {
    const a = generatePaper(pool, baseRequest({ seed: 11, ordering: "random" }));
    const b = generatePaper(pool, baseRequest({ seed: 11, ordering: "random" }));
    expect(a.items.map((i) => i.unitId)).toEqual(b.items.map((i) => i.unitId));
    expect(a.items.map((i) => i.number)).toEqual(a.items.map((_, k) => k + 1));
  });

  it("respects question count and marks-per-question bounds", () => {
    for (let seed = 0; seed < 20; seed++) {
      const r = generatePaper(pool, baseRequest({ seed, questionCount: { min: 8, max: 10 }, marksPerQuestion: { min: 4, max: 12 } }));
      expect(r.items.length).toBeGreaterThanOrEqual(8);
      expect(r.items.length).toBeLessThanOrEqual(10);
      for (const i of r.items) expect(i.marks >= 4 && i.marks <= 12).toBe(true);
      expect(r.totals.totalMarks).toBe(80);
    }
  });

  it("never exceeds the target without allowOverBy, even when going over would be closer", () => {
    const p = [unit("a", 6), unit("b", 6), unit("c", 6)];
    const r = generatePaper(p, baseRequest({ targetMarks: 13, difficultyMix: "any" }));
    expect(r.totals.totalMarks).toBe(12);
    // Over by 5 costs less than under by 1? No: the engine stays at 12.
    const slightly = generatePaper(p, baseRequest({ targetMarks: 13, difficultyMix: "any", allowOverBy: 5 }));
    expect(slightly.totals.totalMarks).toBe(12);
    // Target 17 with 1 extra mark allowed: 18 is much closer than 12.
    const over = generatePaper(p, baseRequest({ targetMarks: 17, difficultyMix: "any", allowOverBy: 1 }));
    expect(over.totals.totalMarks).toBe(18);
    expect(over.totals.overBy).toBe(1);
    const strict = generatePaper(p, baseRequest({ targetMarks: 17, difficultyMix: "any" }));
    expect(strict.totals.totalMarks).toBe(12);
  });

  it("carries part labels and part ids for part units", () => {
    const p = [unit("q1", 10), unit("q1-a", 4, { questionId: "q1", parentQuestionId: "q1", partIds: ["p1"], partLabels: ["(a)"] })];
    const r = generatePaper(p, baseRequest({ targetMarks: 4, difficultyMix: "any", allowParts: true }));
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ unitId: "q1-a", questionId: "q1", partIds: ["p1"], partLabels: ["(a)"], number: 1 });
  });
});
