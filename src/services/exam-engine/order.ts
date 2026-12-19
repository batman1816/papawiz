import { unitBucketMarks, type EngineContext } from "./context";
import { cmp } from "./pool";
import { Rng, deriveSeed } from "./rng";
import type { CandidateUnit, Ordering, PaperItem } from "./types";

/** Index of the topic bucket holding most of the unit's marks (lowest index on ties); -1 if none. */
export function primaryBucket(ctx: EngineContext, u: CandidateUnit): number {
  let best = -1;
  let bestMarks = -1;
  for (const [b, m] of unitBucketMarks(ctx, u)) {
    if (m > bestMarks + 1e-9 || (Math.abs(m - bestMarks) <= 1e-9 && b < best)) {
      best = b;
      bestMarks = m;
    }
  }
  return best;
}

function typeOrder(ctx: EngineContext, units: readonly CandidateUnit[]): Map<string, number> {
  const rest = [...new Set(units.map((u) => u.typeIds[0] ?? ""))].sort(cmp);
  const all = [...new Set([...ctx.request.questionTypes, ...ctx.typeKeys, ...rest])];
  return new Map(all.map((t, i) => [t, i]));
}

/**
 * Order units for the paper:
 * - progressive: multiple choice first, then easy → hard, then fewer marks first;
 * - by_topic: by chosen-topic order (the unit's main topic), then easy → hard;
 * - by_type: by question-type order (questionTypes, then typeMix, then alphabetical), then easy → hard;
 * - random: seeded shuffle.
 * Remaining ties are broken by unit id, so the order never depends on input order.
 */
export function orderUnits(ctx: EngineContext, units: readonly CandidateUnit[], ordering: Ordering, seed: number): CandidateUnit[] {
  const base = [...units].sort((a, b) => cmp(a.id, b.id));
  if (ordering === "random") return new Rng(deriveSeed(seed, "order")).shuffle(base);
  const tail = (a: CandidateUnit, b: CandidateUnit) => a.difficultyRank - b.difficultyRank || a.marks - b.marks || cmp(a.id, b.id);
  if (ordering === "progressive") {
    const mcq = (u: CandidateUnit) => (ctx.mcqTypeIds.has(u.typeIds[0] ?? "") ? 0 : 1);
    return base.sort((a, b) => mcq(a) - mcq(b) || tail(a, b));
  }
  if (ordering === "by_topic") {
    const key = new Map(base.map((u) => {
      const b = primaryBucket(ctx, u);
      return [u.id, b < 0 ? Number.MAX_SAFE_INTEGER : b] as const;
    }));
    return base.sort((a, b) => key.get(a.id)! - key.get(b.id)! || tail(a, b));
  }
  const order = typeOrder(ctx, base);
  const k = (u: CandidateUnit) => order.get(u.typeIds[0] ?? "") ?? Number.MAX_SAFE_INTEGER;
  return base.sort((a, b) => k(a) - k(b) || tail(a, b));
}

/** Renumber items 1…n in their current order. */
export function renumber(items: readonly PaperItem[]): PaperItem[] {
  return items.map((item, i) => ({ ...item, number: i + 1 }));
}
