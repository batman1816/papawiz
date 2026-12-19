import { buildContext, type EngineContext } from "./context";
import { checkFeasibility } from "./feasibility";
import { orderUnits } from "./order";
import { buildResult, itemFromUnit } from "./paper";
import { filterPool, type FilteredPool } from "./pool";
import { hashString } from "./rng";
import { parseRequest, type GenerateRequest, type GenerateRequestInput } from "./schema";
import { prepareUnits, selectUnits } from "./select";
import { TopicResolver } from "./topics";
import type { CandidateUnit, EngineOptions, GenerateResult } from "./types";

function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * Seed used when the request has none. The core may not use Math.random, so it is derived from
 * the request itself; the server layer should normally pick a random seed and pass it in.
 */
export function defaultSeed(request: GenerateRequest): number {
  return hashString(stableStringify({ ...request, seed: undefined }));
}

export interface PreparedRun {
  request: GenerateRequest;
  seed: number;
  resolver: TopicResolver;
  filtered: FilteredPool;
  ctx: EngineContext;
}

export function prepareRun(
  pool: readonly CandidateUnit[],
  requestInput: GenerateRequestInput,
  options: EngineOptions,
  extra: { seed?: number; lockedUnitIds?: readonly string[]; excludeQuestionIds?: ReadonlySet<string>; excludeGroupKeys?: ReadonlySet<string> } = {},
): PreparedRun {
  const request = parseRequest(requestInput);
  const seed = extra.seed ?? request.seed ?? defaultSeed(request);
  const resolver = new TopicResolver(pool, options.nodePaths);
  const filtered = filterPool(pool, request, {
    seed,
    resolver,
    lockedUnitIds: extra.lockedUnitIds ?? request.lockedItems,
    excludeQuestionIds: extra.excludeQuestionIds,
    excludeGroupKeys: extra.excludeGroupKeys,
  });
  const ctx = buildContext(request, [...filtered.candidates, ...filtered.locked], resolver, options);
  return { request, seed, resolver, filtered, ctx };
}

/**
 * Generate a paper from a candidate pool (docs/exam-engine.md §3). Pure and deterministic:
 * the same pool, request (including seed) and engine version always give the same paper.
 * Throws EngineRequestError if the request is invalid.
 */
export function generatePaper(pool: readonly CandidateUnit[], request: GenerateRequestInput, options: EngineOptions = {}): GenerateResult {
  const run = prepareRun(pool, request, options);
  const { ctx, filtered, seed } = run;
  const feasibility = checkFeasibility(ctx, filtered);
  const units = [...filtered.candidates, ...filtered.locked];
  const lockedIds = new Set(filtered.locked.map((u) => u.id));
  const prepared = prepareUnits(ctx, units, lockedIds);
  const outcome = selectUnits(ctx, prepared, seed);
  const chosen = outcome.selected.map((i) => prepared.units[i]!);
  const ordered = orderUnits(ctx, chosen, ctx.request.ordering, seed);
  return buildResult({
    ctx,
    items: ordered.map((u, i) => itemFromUnit(u, i + 1, lockedIds.has(u.id))),
    units: ordered,
    seed,
    stats: filtered.stats,
    feasibility,
    cost: outcome.cost,
    restarts: outcome.restarts,
  });
}
