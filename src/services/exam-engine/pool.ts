import { Rng, deriveSeed } from "./rng";
import type { GenerateRequest } from "./schema";
import { TopicResolver, unitTopicIds } from "./topics";
import { DIFFICULTIES, type CandidateUnit, type PoolStats, type RemovalReason } from "./types";

const ELIGIBLE_LICENCES = new Set(["permitted", "licensed"]);

export function emptyRemovalCounts(): Record<RemovalReason, number> {
  return {
    invalid: 0,
    ineligible: 0,
    excluded: 0,
    parts: 0,
    topic: 0,
    type: 0,
    source: 0,
    marks: 0,
    previouslyUsed: 0,
    duplicate: 0,
  };
}

/** Compare strings by UTF-16 code units (locale-independent, deterministic). */
export function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Duplicate groups over the whole pool: questions sharing a content hash or duplicate group are
 * one group (transitively). Returns questionId -> group key (the smallest question id in the group).
 */
export function buildDuplicateGroups(units: readonly CandidateUnit[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r) ?? r;
    let c = x;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const add = (x: string) => {
    if (!parent.has(x)) parent.set(x, x);
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const u of units) {
    const q = "q:" + u.questionId;
    add(q);
    if (u.contentHash) {
      add("h:" + u.contentHash);
      union(q, "h:" + u.contentHash);
    }
    if (u.duplicateGroup) {
      add("g:" + u.duplicateGroup);
      union(q, "g:" + u.duplicateGroup);
    }
  }
  const canonical = new Map<string, string>();
  for (const key of parent.keys()) {
    if (!key.startsWith("q:")) continue;
    const root = find(key);
    const qid = key.slice(2);
    const cur = canonical.get(root);
    if (cur === undefined || cmp(qid, cur) < 0) canonical.set(root, qid);
  }
  const out = new Map<string, string>();
  for (const key of parent.keys()) {
    if (key.startsWith("q:")) out.set(key.slice(2), canonical.get(find(key))!);
  }
  return out;
}

export interface PoolFilterOptions {
  seed: number;
  resolver: TopicResolver;
  lockedUnitIds?: readonly string[];
  /** Questions that may not be offered (e.g. already in the paper, for replace). */
  excludeQuestionIds?: ReadonlySet<string>;
  /** Duplicate groups that may not be offered. */
  excludeGroupKeys?: ReadonlySet<string>;
}

export interface FilteredPool {
  /** Selectable units, sorted by id. One question per duplicate group. */
  candidates: CandidateUnit[];
  /** Locked units found in the pool (kept regardless of filters). */
  locked: CandidateUnit[];
  missingLocked: string[];
  stats: PoolStats;
  groups: Map<string, string>;
}

function isValid(u: CandidateUnit): boolean {
  return (
    Number.isInteger(u.marks) &&
    u.marks > 0 &&
    (DIFFICULTIES as readonly string[]).includes(u.difficulty) &&
    typeof u.id === "string" &&
    typeof u.questionId === "string"
  );
}

function isEligible(u: CandidateUnit): boolean {
  if (u.status !== undefined && u.status !== "approved") return false;
  if (u.licenceStatus !== undefined && !ELIGIBLE_LICENCES.has(u.licenceStatus)) return false;
  if (u.syllabusValid === false) return false;
  return true;
}

/** Topic compatibility (§3.1 rule 3). */
export function topicAllowed(u: CandidateUnit, request: GenerateRequest, resolver: TopicResolver): boolean {
  const { include, exclude } = request.topics;
  const ids = unitTopicIds(u);
  if (include.length > 0) {
    const inside = ids.some((node) => {
      const path = resolver.unitTopicPath(u, node);
      return include.some((inc) => resolver.inSubtree(path, inc));
    });
    if (!inside) return false;
  }
  if (exclude.length > 0) {
    const primaries = u.primaryTopicIds.length > 0 ? u.primaryTopicIds : ids;
    for (const node of primaries) {
      const path = resolver.unitTopicPath(u, node);
      if (exclude.some((ex) => resolver.inSubtree(path, ex))) return false;
    }
  }
  return true;
}

function sourceAllowed(u: CandidateUnit, request: GenerateRequest): boolean {
  const s = request.sources;
  if (!s) return true;
  if (s.years && s.years.length > 0 && (u.year === null || !s.years.includes(u.year))) return false;
  if (s.sessionIds && s.sessionIds.length > 0 && (u.sessionId === null || !s.sessionIds.includes(u.sessionId))) return false;
  if (s.paperNumbers && s.paperNumbers.length > 0 && (u.paperNumber === null || !s.paperNumbers.includes(u.paperNumber))) return false;
  if (s.variants && s.variants.length > 0 && (u.variant === null || !s.variants.includes(u.variant))) return false;
  return true;
}

function marksAllowed(u: CandidateUnit, request: GenerateRequest): boolean {
  const b = request.marksPerQuestion;
  if (!b) return true;
  if (b.min !== undefined && u.marks < b.min) return false;
  if (b.max !== undefined && u.marks > b.max) return false;
  return true;
}

/**
 * Candidate pool (docs/exam-engine.md §3.1): eligibility, topic include/exclude by subtree,
 * types, sources, marks-per-question bounds, previously used, parts, then duplicate-group
 * collapse (one question per group, picked by seed). Locked units are returned separately and
 * block their own question and duplicate group.
 */
export function filterPool(pool: readonly CandidateUnit[], request: GenerateRequest, opts: PoolFilterOptions): FilteredPool {
  const removed = emptyRemovalCounts();
  const sorted = [...pool].sort((a, b) => cmp(a.id, b.id));
  const groups = buildDuplicateGroups(sorted);
  const groupOf = (q: string) => groups.get(q) ?? q;

  const lockedIds = new Set(opts.lockedUnitIds ?? []);
  const locked: CandidateUnit[] = [];
  const seenLocked = new Set<string>();
  for (const u of sorted) {
    if (lockedIds.has(u.id) && !seenLocked.has(u.id)) {
      locked.push(u);
      seenLocked.add(u.id);
    }
  }
  const missingLocked = [...lockedIds].filter((id) => !seenLocked.has(id));
  const blockedGroups = new Set<string>(opts.excludeGroupKeys ?? []);
  for (const u of locked) blockedGroups.add(groupOf(u.questionId));

  const usedGroups = new Set<string>();
  for (const u of sorted) if (u.recentlyUsed) usedGroups.add(groupOf(u.questionId));

  const typeSet = new Set(request.questionTypes);
  const survivors: CandidateUnit[] = [];
  for (const u of sorted) {
    if (seenLocked.has(u.id)) continue;
    let reason: RemovalReason | null = null;
    if (!isValid(u)) reason = "invalid";
    else if (!isEligible(u)) reason = "ineligible";
    else if (blockedGroups.has(groupOf(u.questionId)) || opts.excludeQuestionIds?.has(u.questionId)) reason = "excluded";
    else if (u.partIds !== null && !request.allowParts) reason = "parts";
    else if (!topicAllowed(u, request, opts.resolver)) reason = "topic";
    else if (typeSet.size > 0 && !typeSet.has(u.typeIds[0] ?? "")) reason = "type";
    else if (!sourceAllowed(u, request)) reason = "source";
    else if (!marksAllowed(u, request)) reason = "marks";
    else if (request.excludePreviouslyUsed && usedGroups.has(groupOf(u.questionId))) reason = "previouslyUsed";
    if (reason) removed[reason]++;
    else survivors.push(u);
  }

  // Collapse duplicate groups: one question per group, chosen by seed.
  const questionsByGroup = new Map<string, string[]>();
  for (const u of survivors) {
    const g = groupOf(u.questionId);
    const list = questionsByGroup.get(g);
    if (!list) questionsByGroup.set(g, [u.questionId]);
    else if (!list.includes(u.questionId)) list.push(u.questionId);
  }
  const chosen = new Map<string, string>();
  for (const [g, qs] of questionsByGroup) {
    qs.sort(cmp);
    const pick = qs.length === 1 ? qs[0]! : qs[new Rng(deriveSeed(opts.seed, "duplicate", g)).int(qs.length)]!;
    chosen.set(g, pick);
  }
  const candidates: CandidateUnit[] = [];
  for (const u of survivors) {
    if (chosen.get(groupOf(u.questionId)) === u.questionId) candidates.push(u);
    else removed.duplicate++;
  }

  return {
    candidates,
    locked,
    missingLocked,
    groups,
    stats: {
      input: pool.length,
      candidates: candidates.length,
      questions: new Set(candidates.map((u) => u.questionId)).size,
      removed,
    },
  };
}
