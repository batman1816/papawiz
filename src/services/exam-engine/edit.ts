/**
 * Editing operations (docs/exam-engine.md §3.5). All are pure: they return a new result and
 * never mutate their inputs.
 */
import type { EngineContext } from "./context";
import { generatePaper, prepareRun } from "./generate";
import { primaryBucket } from "./order";
import { buildResult, itemFromUnit, summarize, unitFromItem } from "./paper";
import { buildDuplicateGroups, cmp } from "./pool";
import { Rng, deriveSeed } from "./rng";
import type { GenerateRequestInput } from "./schema";
import type { TopicResolver } from "./topics";
import type { CandidateUnit, EngineOptions, GenerateResult, PaperItem, PaperSummary, PaperTotals } from "./types";

function unitsForItems(pool: readonly CandidateUnit[], items: readonly PaperItem[], resolver: TopicResolver): CandidateUnit[] {
  const byId = new Map(pool.map((u) => [u.id, u]));
  return items.map((it) => byId.get(it.unitId) ?? unitFromItem(it, resolver));
}

function rebuild(ctx: EngineContext, resolver: TopicResolver, pool: readonly CandidateUnit[], paper: GenerateResult, items: PaperItem[]): GenerateResult {
  return buildResult({
    ctx,
    items,
    units: unitsForItems(pool, items, resolver),
    seed: paper.seed,
    stats: paper.stats.pool,
    feasibility: paper.shortfall,
    cost: paper.stats.cost,
    restarts: paper.stats.restarts,
  });
}

function editRun(pool: readonly CandidateUnit[], request: GenerateRequestInput, paper: GenerateResult, options: EngineOptions) {
  return prepareRun(pool, request, options, { seed: paper.seed, lockedUnitIds: paper.items.map((i) => i.unitId) });
}

/** Recalculate totals and summaries for a list of items. */
export function recalcTotals(
  pool: readonly CandidateUnit[],
  request: GenerateRequestInput,
  items: readonly PaperItem[],
  options: EngineOptions = {},
): { totals: PaperTotals; summary: PaperSummary } {
  const run = prepareRun(pool, request, options, { seed: 0, lockedUnitIds: items.map((i) => i.unitId) });
  return summarize(run.ctx, unitsForItems(pool, items, run.resolver));
}

export interface ReplaceOptions extends EngineOptions {
  /** 0 for the first replacement; increase it for "replace again" to cycle through alternatives. */
  attempt?: number;
}

export interface ReplaceResult {
  paper: GenerateResult;
  replacement: CandidateUnit | null;
  /** How many alternatives exist (the cycle length). */
  alternatives: number;
}

/**
 * Replace one item. Same filters as the request; never a question (or duplicate) already in the
 * paper; never pushes the total over targetMarks + allowOverBy. Preference: same marks, then same
 * topic and difficulty; within a preference level the order is seeded, and `attempt` cycles.
 */
export function replaceItem(
  pool: readonly CandidateUnit[],
  request: GenerateRequestInput,
  paper: GenerateResult,
  unitId: string,
  options: ReplaceOptions = {},
): ReplaceResult {
  const index = paper.items.findIndex((i) => i.unitId === unitId);
  const item = paper.items[index];
  if (!item) throw new Error(`Item ${unitId} is not in the paper.`);
  const groups = buildDuplicateGroups(pool);
  const questions = new Set(paper.items.map((i) => i.questionId));
  const groupKeys = new Set([...questions].map((q) => groups.get(q) ?? q));
  const run = prepareRun(pool, request, options, {
    seed: paper.seed,
    lockedUnitIds: [],
    excludeQuestionIds: questions,
    excludeGroupKeys: groupKeys,
  });
  const { ctx, resolver } = run;
  const room = ctx.cap - (paper.totals.totalMarks - item.marks);
  const original = pool.find((u) => u.id === unitId) ?? unitFromItem(item, resolver);
  const origBucket = primaryBucket(ctx, original);

  const rng = new Rng(deriveSeed(paper.seed, "replace", unitId));
  const ranked = run.filtered.candidates
    .map((u) => ({ u, key: rng.nextU32() }))
    .filter(({ u }) => u.marks <= room)
    .map(({ u, key }) => {
      const sameMarks = u.marks === item.marks;
      const sameTopic = origBucket >= 0 && primaryBucket(ctx, u) === origBucket;
      const sameDiff = u.difficulty === item.difficulty;
      const tier = sameMarks
        ? sameTopic && sameDiff
          ? 0
          : sameTopic || sameDiff
            ? 1
            : 2
        : sameTopic && sameDiff
          ? 3
          : sameTopic || sameDiff
            ? 4
            : 5;
      return { u, key, tier, delta: Math.abs(u.marks - item.marks) };
    })
    .sort((a, b) => a.tier - b.tier || a.delta - b.delta || a.key - b.key || cmp(a.u.id, b.u.id));

  if (ranked.length === 0) return { paper, replacement: null, alternatives: 0 };
  const attempt = Math.max(0, Math.floor(options.attempt ?? 0));
  const pick = ranked[attempt % ranked.length]!.u;
  const items = paper.items.slice();
  items[index] = itemFromUnit(pick, item.number, false);
  const er = editRun(pool, request, paper, options);
  return { paper: rebuild(er.ctx, er.resolver, pool, paper, items), replacement: pick, alternatives: ranked.length };
}

/** Remove one item; totals recalculate and the paper may now be under target. */
export function removeItem(
  pool: readonly CandidateUnit[],
  request: GenerateRequestInput,
  paper: GenerateResult,
  unitId: string,
  options: EngineOptions = {},
): GenerateResult {
  if (!paper.items.some((i) => i.unitId === unitId)) throw new Error(`Item ${unitId} is not in the paper.`);
  const items = paper.items.filter((i) => i.unitId !== unitId);
  const er = editRun(pool, request, { ...paper, items }, options);
  return rebuild(er.ctx, er.resolver, pool, paper, items);
}

/** Move an item from one position to another (0-based) and renumber. Totals do not change. */
export function moveItem(paper: GenerateResult, from: number, to: number): GenerateResult {
  const n = paper.items.length;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= n || to < 0 || to >= n) {
    throw new RangeError(`Cannot move item ${from} to ${to} in a paper of ${n} items.`);
  }
  const items = paper.items.slice();
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved!);
  return { ...paper, items: items.map((it, i) => ({ ...it, number: i + 1 })) };
}

/** Lock or unlock an item (locked items are kept on regeneration). */
export function setLocked(paper: GenerateResult, unitId: string, locked: boolean): GenerateResult {
  if (!paper.items.some((i) => i.unitId === unitId)) throw new Error(`Item ${unitId} is not in the paper.`);
  return { ...paper, items: paper.items.map((i) => (i.unitId === unitId ? { ...i, locked } : i)) };
}

/** Seed for the next regeneration when the caller does not supply one. */
export function nextSeed(seed: number): number {
  return deriveSeed(seed, "regenerate");
}

/**
 * Regenerate with a new seed, keeping locked items (from the paper and the request) and
 * re-running selection for the remaining marks.
 */
export function regenerate(
  pool: readonly CandidateUnit[],
  request: GenerateRequestInput,
  paper: GenerateResult,
  options: EngineOptions & { seed?: number } = {},
): GenerateResult {
  const { seed, ...engineOptions } = options;
  const prior = request.lockedItems ?? [];
  const locked = [...new Set([...prior, ...paper.items.filter((i) => i.locked).map((i) => i.unitId)])];
  return generatePaper(pool, { ...request, seed: seed ?? nextSeed(paper.seed), lockedItems: locked }, engineOptions);
}
