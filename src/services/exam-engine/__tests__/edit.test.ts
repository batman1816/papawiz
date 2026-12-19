import { describe, expect, it } from "vitest";
import { Rng } from "../rng";
import { buildDuplicateGroups } from "../pool";
import { generatePaper, moveItem, nextSeed, recalcTotals, regenerate, removeItem, replaceItem, setLocked } from "../index";
import { baseRequest, makePool, unit } from "./helpers";

describe("editing operations", () => {
  const { pool } = makePool(new Rng(31), { questions: 300 });
  const request = baseRequest({ seed: 77 });
  const paper = generatePaper(pool, request);

  it("replaceItem prefers same marks, then same topic and difficulty, never a question already in the paper", () => {
    const target = paper.items[2]!;
    const { paper: next, replacement, alternatives } = replaceItem(pool, request, paper, target.unitId);
    expect(replacement).not.toBeNull();
    expect(alternatives).toBeGreaterThan(1);
    expect(replacement!.marks).toBe(target.marks);
    expect(replacement!.difficulty).toBe(target.difficulty);
    const groups = buildDuplicateGroups(pool);
    const others = paper.items.filter((i) => i !== target).map((i) => groups.get(i.questionId));
    expect(others).not.toContain(groups.get(replacement!.questionId));
    expect(replacement!.questionId).not.toBe(target.questionId);
    expect(next.items[2]!.unitId).toBe(replacement!.id);
    expect(next.items[2]!.number).toBe(3);
    expect(next.totals.totalMarks).toBe(paper.totals.totalMarks);
    expect(next.items).toHaveLength(paper.items.length);
  });

  it("replace again cycles through alternatives deterministically", () => {
    const id = paper.items[0]!.unitId;
    const seen = new Set<string>();
    for (let attempt = 0; attempt < 5; attempt++) {
      const a = replaceItem(pool, request, paper, id, { attempt });
      const b = replaceItem(pool, request, paper, id, { attempt });
      expect(a.replacement!.id).toBe(b.replacement!.id);
      seen.add(a.replacement!.id);
    }
    expect(seen.size).toBe(5);
    const { alternatives } = replaceItem(pool, request, paper, id);
    expect(replaceItem(pool, request, paper, id, { attempt: alternatives }).replacement!.id).toBe(
      replaceItem(pool, request, paper, id, { attempt: 0 }).replacement!.id,
    );
  });

  it("replaceItem never pushes the paper over target and reports when nothing fits", () => {
    const p = [unit("a", 5), unit("b", 5), unit("c", 8)];
    const req = baseRequest({ targetMarks: 10, difficultyMix: "any" });
    const r = generatePaper(p, req);
    expect(r.totals.totalMarks).toBe(10);
    const res = replaceItem(p, req, r, r.items[0]!.unitId);
    expect(res.replacement).toBeNull();
    expect(res.paper).toBe(r);
    expect(() => replaceItem(p, req, r, "nope")).toThrow();
  });

  it("removeItem recalculates totals and reports the paper as under target", () => {
    const victim = paper.items[1]!;
    const next = removeItem(pool, request, paper, victim.unitId);
    expect(next.items).toHaveLength(paper.items.length - 1);
    expect(next.totals.totalMarks).toBe(80 - victim.marks);
    expect(next.items.map((i) => i.number)).toEqual(next.items.map((_, k) => k + 1));
    expect(next.shortfall.find((s) => s.code === "TOTAL_UNDER_TARGET")).toMatchObject({ requested: 80, available: 80 - victim.marks });
    const d = next.summary.difficulty.find((x) => x.key === victim.difficulty)!;
    const before = paper.summary.difficulty.find((x) => x.key === victim.difficulty)!;
    expect(d.marks).toBe(before.marks - victim.marks);
  });

  it("moveItem renumbers without changing totals", () => {
    const next = moveItem(paper, 0, paper.items.length - 1);
    expect(next.items[paper.items.length - 1]!.unitId).toBe(paper.items[0]!.unitId);
    expect(next.items.map((i) => i.number)).toEqual(paper.items.map((i) => i.number));
    expect(next.totals).toEqual(paper.totals);
    expect(() => moveItem(paper, -1, 0)).toThrow();
  });

  it("recalcTotals matches the generator's totals", () => {
    const t = recalcTotals(pool, request, paper.items);
    expect(t.totals).toEqual(paper.totals);
    expect(t.summary).toEqual(paper.summary);
  });

  it("recalcTotals still works for items no longer in the pool", () => {
    const t = recalcTotals([], request, paper.items);
    expect(t.totals.totalMarks).toBe(paper.totals.totalMarks);
    expect(t.summary.difficulty).toEqual(paper.summary.difficulty);
  });

  it("regenerate uses a new seed and keeps locked items", () => {
    let p = setLocked(paper, paper.items[0]!.unitId, true);
    p = setLocked(p, paper.items[1]!.unitId, true);
    const next = regenerate(pool, request, p);
    expect(next.seed).toBe(nextSeed(paper.seed));
    expect(next.seed).not.toBe(paper.seed);
    for (const id of [paper.items[0]!.unitId, paper.items[1]!.unitId]) {
      expect(next.items.find((i) => i.unitId === id)?.locked).toBe(true);
    }
    expect(next.items.map((i) => i.unitId).sort()).not.toEqual(paper.items.map((i) => i.unitId).sort());
    expect(next.totals.totalMarks).toBe(80);
    const explicit = regenerate(pool, request, p, { seed: 5 });
    expect(explicit.seed).toBe(5);
  });

  it("edits never mutate their input", () => {
    const snapshot = JSON.stringify(paper);
    replaceItem(pool, request, paper, paper.items[0]!.unitId);
    removeItem(pool, request, paper, paper.items[0]!.unitId);
    moveItem(paper, 0, 1);
    setLocked(paper, paper.items[0]!.unitId, true);
    expect(JSON.stringify(paper)).toBe(snapshot);
  });
});
