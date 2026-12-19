import { describe, expect, it } from "vitest";
import { difficultyTargets, largestRemainder, topicTargets, typeTargets } from "../targets";
import { parseRequest } from "../schema";
import { Rng } from "../rng";
import { baseRequest } from "./helpers";

describe("largest remainder targets", () => {
  it("splits 80 marks 30/40/30 into 24/32/24", () => {
    expect(difficultyTargets(parseRequest(baseRequest()))).toEqual({ easy: 24, medium: 32, hard: 24 });
  });

  it("always sums exactly to the total (random weights)", () => {
    const rng = new Rng(11);
    for (let k = 0; k < 300; k++) {
      const total = 1 + rng.int(200);
      const weights = Array.from({ length: 1 + rng.int(8) }, (_, i) => ({ key: `k${i}`, weight: rng.float() * 10 }));
      if (weights.every((w) => w.weight === 0)) continue;
      const alloc = largestRemainder(total, weights);
      expect(alloc.reduce((a, b) => a + b.marks, 0)).toBe(total);
      alloc.forEach((a, i) => {
        const exact = (total * weights[i]!.weight) / weights.reduce((s, w) => s + w.weight, 0);
        expect(Math.abs(a.marks - exact)).toBeLessThan(1);
      });
    }
  });

  it("gives tied remainders to earlier keys deterministically", () => {
    expect(largestRemainder(10, [{ key: "a", weight: 1 }, { key: "b", weight: 1 }, { key: "c", weight: 1 }]).map((a) => a.marks)).toEqual([4, 3, 3]);
    expect(largestRemainder(7, [{ key: "a", weight: 33.3 }, { key: "b", weight: 33.3 }, { key: "c", weight: 33.4 }]).map((a) => a.marks)).toEqual([2, 2, 3]);
  });

  it("returns null for 'any' difficulty and no type mix", () => {
    const r = parseRequest(baseRequest({ difficultyMix: "any" }));
    expect(difficultyTargets(r)).toBeNull();
    expect(typeTargets(r)).toBeNull();
  });

  it("topic targets: equal by default, weighted when given", () => {
    const r = parseRequest(baseRequest({ targetMarks: 50 }));
    expect(topicTargets(r, ["a", "b", "c"]).map((a) => a.marks)).toEqual([17, 17, 16]);
    const w = parseRequest(baseRequest({ targetMarks: 50, topics: { include: ["a", "b"], exclude: [] }, topicWeights: { a: 3, b: 1 } }));
    expect(topicTargets(w, ["a", "b"]).map((a) => a.marks)).toEqual([38, 12]);
  });

  it("type targets follow typeMix", () => {
    const r = parseRequest(baseRequest({ targetMarks: 60, typeMix: { mcq: 25, structured: 75 } }));
    expect(typeTargets(r)).toEqual([{ key: "mcq", marks: 15 }, { key: "structured", marks: 45 }]);
  });
});
