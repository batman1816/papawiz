import { DIFFICULTIES, type Difficulty } from "./types";
import type { GenerateRequest } from "./schema";

export interface Allocation {
  key: string;
  marks: number;
}

/**
 * Largest-remainder (Hamilton) apportionment of `total` integer marks by `weights`.
 * Results are integers summing exactly to `total` (if any weight is positive).
 * Ties in remainders go to the earlier key, so the result is deterministic.
 */
export function largestRemainder(total: number, weights: ReadonlyArray<{ key: string; weight: number }>): Allocation[] {
  const sum = weights.reduce((a, w) => a + Math.max(0, w.weight), 0);
  if (sum <= 0) return weights.map((w) => ({ key: w.key, marks: 0 }));
  const rows = weights.map((w, index) => {
    const raw = (total * Math.max(0, w.weight)) / sum;
    // Round away floating noise so e.g. 80 × 30 / 100 is exactly 24.
    const clean = Math.round(raw * 1e9) / 1e9;
    const floor = Math.floor(clean);
    return { key: w.key, index, floor, rem: clean - floor };
  });
  let left = total - rows.reduce((a, r) => a + r.floor, 0);
  const order = [...rows].sort((a, b) => b.rem - a.rem || a.index - b.index);
  const extra = new Map<number, number>();
  for (const r of order) {
    if (left <= 0) break;
    extra.set(r.index, 1);
    left--;
  }
  return rows.map((r) => ({ key: r.key, marks: r.floor + (extra.get(r.index) ?? 0) }));
}

/** Difficulty targets in marks, or null when the mix is 'any'. */
export function difficultyTargets(request: GenerateRequest): Record<Difficulty, number> | null {
  if (request.difficultyMix === "any") return null;
  const mix = request.difficultyMix;
  const alloc = largestRemainder(
    request.targetMarks,
    DIFFICULTIES.map((d) => ({ key: d, weight: mix[d] })),
  );
  const out = { easy: 0, medium: 0, hard: 0 } as Record<Difficulty, number>;
  for (const a of alloc) out[a.key as Difficulty] = a.marks;
  return out;
}

/** Type targets in marks (in typeMix key order), or null when no typeMix is given. */
export function typeTargets(request: GenerateRequest): Allocation[] | null {
  if (!request.typeMix) return null;
  return largestRemainder(
    request.targetMarks,
    Object.entries(request.typeMix).map(([key, weight]) => ({ key, weight })),
  );
}

/** Topic targets over the topic buckets: by topicWeights, else equal shares. */
export function topicTargets(request: GenerateRequest, buckets: readonly string[]): Allocation[] {
  if (buckets.length === 0) return [];
  const weights = request.topicWeights;
  const hasWeights = weights !== undefined && buckets.some((b) => (weights[b] ?? 0) > 0);
  return largestRemainder(
    request.targetMarks,
    buckets.map((key) => ({ key, weight: hasWeights ? (weights[key] ?? 0) : 1 })),
  );
}
