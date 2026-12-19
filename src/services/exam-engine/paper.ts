import { difficultyIndex, unitBucketMarks, type EngineContext } from "./context";
import { resultShortfall } from "./feasibility";
import { cmp } from "./pool";
import type { TopicResolver } from "./topics";
import { unitTopicIds } from "./topics";
import {
  DIFFICULTIES,
  type CandidateUnit,
  type GenerateResult,
  type MarkSummaryRow,
  type PaperItem,
  type PaperSummary,
  type PaperTotals,
  type PoolStats,
  type Shortfall,
} from "./types";

export const ENGINE_VERSION = "1.0.0";

const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export function itemFromUnit(u: CandidateUnit, number: number, locked: boolean): PaperItem {
  const item: PaperItem = {
    number,
    unitId: u.id,
    questionId: u.questionId,
    partIds: u.partIds ? [...u.partIds] : null,
    marks: u.marks,
    difficulty: u.difficulty,
    typeId: u.typeIds[0] ?? null,
    topicIds: unitTopicIds(u).sort(cmp),
    locked,
    recentlyUsed: u.recentlyUsed,
    suggestedMinutes: 0,
  };
  if (u.partLabels) item.partLabels = [...u.partLabels];
  return item;
}

/** Reconstruct a unit from a paper item when the pool no longer has it (topics split equally). */
export function unitFromItem(item: PaperItem, resolver: TopicResolver): CandidateUnit {
  const topicMarks: Record<string, number> = {};
  const topicPaths: Record<string, string> = {};
  for (const t of item.topicIds) {
    topicMarks[t] = item.marks / item.topicIds.length;
    const p = resolver.pathOf(t);
    if (p !== undefined) topicPaths[t] = p;
  }
  return {
    id: item.unitId,
    questionId: item.questionId,
    parentQuestionId: item.partIds ? item.questionId : null,
    partIds: item.partIds,
    marks: item.marks,
    difficulty: item.difficulty,
    difficultyRank: difficultyIndex(item.difficulty) + 1,
    typeIds: item.typeId ? [item.typeId] : [],
    topicMarks,
    topicPaths,
    primaryTopicIds: [],
    contentHash: null,
    duplicateGroup: null,
    year: null,
    sessionId: null,
    paperNumber: null,
    variant: null,
    recentlyUsed: item.recentlyUsed,
  };
}

/** Totals and summaries (docs/exam-engine.md §4). */
export function summarize(ctx: EngineContext, units: readonly CandidateUnit[]): { totals: PaperTotals; summary: PaperSummary } {
  const totalMarks = units.reduce((a, u) => a + u.marks, 0);
  const diff = [0, 0, 0];
  const topics = ctx.buckets.map(() => 0);
  const types = new Map<string, number>();
  for (const u of units) {
    diff[difficultyIndex(u.difficulty)]! += u.marks;
    for (const [b, m] of unitBucketMarks(ctx, u)) topics[b]! += m;
    const t = u.typeIds[0];
    if (t !== undefined) types.set(t, (types.get(t) ?? 0) + u.marks);
  }
  const difficulty: MarkSummaryRow[] = DIFFICULTIES.map((d, i) => ({
    key: d,
    targetMarks: ctx.diffTargets ? ctx.diffTargets[d] : null,
    marks: diff[i]!,
  }));
  const topicRows: MarkSummaryRow[] = ctx.buckets.map((b, i) => ({
    key: b,
    targetMarks: ctx.topicTargets[i] ?? null,
    marks: round(topics[i]!),
  }));
  const typeKeys = [...new Set([...ctx.typeKeys, ...[...types.keys()].sort(cmp)])];
  const typeRows: MarkSummaryRow[] = typeKeys.map((k) => {
    const i = ctx.typeKeys.indexOf(k);
    return { key: k, targetMarks: ctx.typeTargets && i >= 0 ? ctx.typeTargets[i]! : null, marks: types.get(k) ?? 0 };
  });
  const assigned = topics.reduce((a, b) => a + b, 0);
  return {
    totals: {
      targetMarks: ctx.target,
      totalMarks,
      questionCount: units.length,
      overBy: Math.max(0, totalMarks - ctx.target),
      underBy: Math.max(0, ctx.target - totalMarks),
    },
    summary: {
      difficulty,
      topics: topicRows,
      unassignedTopicMarks: round(Math.max(0, totalMarks - assigned)),
      types: typeRows,
    },
  };
}

/** Fill in suggested time per item: duration × marks / total. */
export function withTimes(items: readonly PaperItem[], durationMinutes: number): PaperItem[] {
  const total = items.reduce((a, i) => a + i.marks, 0);
  return items.map((i) => ({ ...i, suggestedMinutes: total > 0 ? round((durationMinutes * i.marks) / total, 1) : 0 }));
}

/** Build a result from ordered items. */
export function buildResult(args: {
  ctx: EngineContext;
  items: PaperItem[];
  units: CandidateUnit[];
  seed: number;
  stats: PoolStats;
  feasibility: Shortfall[];
  cost: number;
  restarts: number;
}): GenerateResult {
  const { ctx, units, seed, stats, feasibility, cost, restarts } = args;
  const items = withTimes(
    args.items.map((it, i) => ({ ...it, number: i + 1 })),
    ctx.request.durationMinutes,
  );
  const { totals, summary } = summarize(ctx, units);
  return {
    engineVersion: ENGINE_VERSION,
    seed,
    ordering: ctx.request.ordering,
    items,
    totals,
    summary,
    shortfall: [
      ...feasibility.filter((s) => s.stage === "feasibility"),
      ...resultShortfall(ctx, stats, totals.totalMarks, totals.questionCount),
    ],
    stats: { pool: stats, cost: round(cost, 4), restarts },
  };
}
