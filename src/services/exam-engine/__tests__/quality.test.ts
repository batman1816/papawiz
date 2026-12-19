import { describe, expect, it } from "vitest";
import { Rng } from "../rng";
import { generatePaper } from "../index";
import { baseRequest, makePool } from "./helpers";

describe("selection quality on a realistic pool", () => {
  const { pool, tree } = makePool(new Rng(2026), { questions: 400 });

  it("80-mark paper, 30/40/30: each difficulty within ±4 marks in ≥95% of seeds", () => {
    let good = 0;
    let exact = 0;
    const seeds = 200;
    for (let seed = 0; seed < seeds; seed++) {
      const r = generatePaper(pool, baseRequest({ targetMarks: 80, difficultyMix: { easy: 30, medium: 40, hard: 30 }, seed }));
      expect(r.totals.totalMarks).toBeLessThanOrEqual(80);
      if (r.totals.totalMarks === 80) exact++;
      const ok = r.summary.difficulty.every((d) => Math.abs(d.marks - d.targetMarks!) <= 4);
      if (ok) good++;
    }
    expect(good / seeds).toBeGreaterThanOrEqual(0.95);
    expect(exact / seeds).toBeGreaterThanOrEqual(0.99);
  }, 60_000);

  it("topic balance across chosen chapters stays within tolerance", () => {
    const include = tree.chapters.slice(0, 3);
    let good = 0;
    const seeds = 100;
    for (let seed = 0; seed < seeds; seed++) {
      const r = generatePaper(pool, baseRequest({ targetMarks: 60, topics: { include, exclude: [] }, seed }));
      expect(r.summary.topics.map((t) => t.key)).toEqual(include);
      const ok = r.summary.topics.every((t) => Math.abs(t.marks - t.targetMarks!) <= 5);
      if (ok) good++;
    }
    expect(good / seeds).toBeGreaterThanOrEqual(0.95);
  }, 60_000);

  it("type mix is respected when requested", () => {
    let good = 0;
    for (let seed = 0; seed < 50; seed++) {
      const r = generatePaper(pool, baseRequest({ targetMarks: 60, typeMix: { multiple_choice: 20, structured: 80 }, questionTypes: ["multiple_choice", "structured"], seed }));
      const ok = r.summary.types.every((t) => t.targetMarks === null || Math.abs(t.marks - t.targetMarks) <= 4);
      if (ok) good++;
    }
    expect(good).toBeGreaterThanOrEqual(47);
  });

  it("different seeds give different papers", () => {
    const papers = new Set<string>();
    for (let seed = 0; seed < 30; seed++) {
      const r = generatePaper(pool, baseRequest({ seed }));
      papers.add(r.items.map((i) => i.unitId).sort().join(","));
    }
    expect(papers.size).toBeGreaterThanOrEqual(29);
  });

  it("previously used questions are avoided when not excluded outright", () => {
    let used = 0;
    let usedAvailable = 0;
    for (let seed = 0; seed < 20; seed++) {
      const r = generatePaper(pool, baseRequest({ seed }));
      used += r.items.filter((i) => i.recentlyUsed).length;
      usedAvailable += r.items.length;
    }
    expect(used / usedAvailable).toBeLessThan(0.05);
  });
});
