import { describe, expect, it } from "vitest";
import { Rng } from "../rng";
import { generatePaper } from "../index";
import { baseRequest, makePool } from "./helpers";

describe("performance", () => {
  // ~4,300 questions + their selectable parts ≈ 5,000 units.
  const { pool, tree } = makePool(new Rng(5000), { questions: 4300, chapters: 8, subs: 5, partShare: 0.4 });
  const subtopics = tree.chapters.flatMap((c) => tree.subtopics[c]!);

  const requests = [
    baseRequest({}),
    baseRequest({ targetMarks: 150, allowParts: true, questionCount: { min: 15, max: 25 } }),
    // Heavy: 20 topic buckets, type mix, used penalties, no exact optimum reachable quickly.
    baseRequest({
      targetMarks: 200,
      topics: { include: subtopics.slice(0, 20), exclude: [] },
      typeMix: { structured: 50, short_answer: 30, multiple_choice: 20 },
      allowParts: true,
    }),
  ];

  it("has a pool of at least 5,000 units", () => {
    expect(pool.length).toBeGreaterThanOrEqual(5000);
  });

  for (const [k, req] of requests.entries()) {
    it(`generates from the 5,000-unit pool in under 300 ms (request ${k + 1})`, () => {
      generatePaper(pool, { ...req, seed: 999 }); // warm-up (JIT)
      const times: number[] = [];
      for (let seed = 0; seed < 5; seed++) {
        const t0 = performance.now();
        const r = generatePaper(pool, { ...req, seed });
        times.push(performance.now() - t0);
        expect(r.totals.totalMarks).toBeLessThanOrEqual(r.totals.targetMarks);
      }
      const worst = Math.max(...times);
      console.info(`request ${k + 1}: worst ${worst.toFixed(1)} ms, median ${times.sort((a, b) => a - b)[2]!.toFixed(1)} ms`);
      expect(worst).toBeLessThan(300);
    });
  }
});
