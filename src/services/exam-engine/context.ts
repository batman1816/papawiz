import type { GenerateRequest } from "./schema";
import { difficultyTargets, topicTargets, typeTargets } from "./targets";
import { TopicResolver, normalisedTopicMarks, pathWithin } from "./topics";
import type { CandidateUnit, CostWeights, Difficulty, EngineOptions } from "./types";
import { cmp } from "./pool";

/** Tunable engine constants. Weights are per mark unless stated (see CostWeights). */
export const ENGINE_CONSTANTS = {
  weights: {
    total: 12,
    over: 6,
    difficulty: 1,
    topic: 0.6,
    cover: 3,
    type: 0.6,
    reuse: 1.5,
    countMin: 25,
  } satisfies CostWeights,
  /** Independent restarts; the cheapest result wins. */
  restarts: 30,
  /** Fitting units sampled per construction step. */
  constructSample: 24,
  /** Max unused units fed into the exact subset-sum fill. */
  dpCandidateLimit: 300,
  /** Max unused units fed into the exact fill inside an improvement move. */
  improveDpLimit: 40,
  /** Improvement moves per restart. */
  improveIterations: 120,
  /** Units sampled per swap move (single replacements). */
  improveSample: 16,
  /** Of those, how many are combined into pairs (two-for-one swaps). */
  improvePairSample: 8,
  /** Default MCQ type ids for progressive ordering. */
  mcqTypeIds: ["multiple_choice", "mcq"],
  epsilon: 1e-9,
} as const;

export interface EngineContext {
  request: GenerateRequest;
  resolver: TopicResolver;
  target: number;
  cap: number;
  minCount: number;
  maxCount: number;
  diffTargets: Record<Difficulty, number> | null;
  buckets: string[];
  bucketPaths: Array<string | undefined>;
  topicTargets: number[];
  typeKeys: string[];
  typeTargets: number[] | null;
  weights: CostWeights;
  mcqTypeIds: Set<string>;
  restarts: number;
  improveIterations: number;
}

/** Topic buckets: the maximal included nodes, or the root nodes of the pool when none are chosen. */
function resolveBuckets(request: GenerateRequest, units: readonly CandidateUnit[], resolver: TopicResolver) {
  const include = request.topics.include;
  if (include.length > 0) {
    const maximal = include.filter((a, i) => !include.some((b, j) => j !== i && b !== a && resolver.nodeWithin(a, b)));
    const unique = [...new Set(maximal)];
    return { buckets: unique, paths: unique.map((b) => resolver.pathOf(b)) };
  }
  const roots = new Set<string>();
  for (const u of units) {
    for (const [node] of normalisedTopicMarks(u)) {
      const root = resolver.unitTopicPath(u, node).split(".")[0];
      if (root) roots.add(root);
    }
  }
  const sortedRoots = [...roots].sort(cmp);
  return {
    buckets: sortedRoots.map((r) => resolver.nodeForPath(r) ?? r),
    paths: sortedRoots as Array<string | undefined>,
  };
}

export function buildContext(
  request: GenerateRequest,
  units: readonly CandidateUnit[],
  resolver: TopicResolver,
  options: EngineOptions = {},
): EngineContext {
  const { buckets, paths } = resolveBuckets(request, units, resolver);
  const tt = typeTargets(request);
  return {
    request,
    resolver,
    target: request.targetMarks,
    cap: request.targetMarks + request.allowOverBy,
    minCount: request.questionCount?.min ?? 0,
    maxCount: request.questionCount?.max ?? Number.MAX_SAFE_INTEGER,
    diffTargets: difficultyTargets(request),
    buckets,
    bucketPaths: paths,
    topicTargets: topicTargets(request, buckets).map((a) => a.marks),
    typeKeys: tt ? tt.map((a) => a.key) : [],
    typeTargets: tt ? tt.map((a) => a.marks) : null,
    weights: { ...ENGINE_CONSTANTS.weights, ...options.weights },
    mcqTypeIds: new Set(options.mcqTypeIds ?? ENGINE_CONSTANTS.mcqTypeIds),
    restarts: Math.max(1, Math.floor(options.restarts ?? ENGINE_CONSTANTS.restarts)),
    improveIterations: Math.max(0, Math.floor(options.improveIterations ?? ENGINE_CONSTANTS.improveIterations)),
  };
}

function isExcludedPath(ctx: EngineContext, path: string): boolean {
  return ctx.request.topics.exclude.some((ex) => ctx.resolver.inSubtree(path, ex));
}

function bucketOfPath(ctx: EngineContext, path: string): number {
  for (let b = 0; b < ctx.buckets.length; b++) {
    const bp = ctx.bucketPaths[b];
    if (bp !== undefined ? pathWithin(path, bp) : ctx.resolver.inSubtree(path, ctx.buckets[b]!)) return b;
  }
  return -1;
}

/** Marks a unit contributes to each topic bucket (bucket index -> marks). */
export function unitBucketMarks(ctx: EngineContext, unit: CandidateUnit): Map<number, number> {
  const out = new Map<number, number>();
  for (const [node, marks] of normalisedTopicMarks(unit)) {
    const path = ctx.resolver.unitTopicPath(unit, node);
    if (isExcludedPath(ctx, path)) continue;
    const b = bucketOfPath(ctx, path);
    if (b >= 0) out.set(b, (out.get(b) ?? 0) + marks);
  }
  return out;
}

export function difficultyIndex(d: Difficulty): number {
  return d === "easy" ? 0 : d === "medium" ? 1 : 2;
}
