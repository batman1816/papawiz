/**
 * Live numbers for the builder: how many questions the filters leave and what a build would
 * roughly give. Works on a compact copy of the question pool that the page sends to the browser,
 * so nothing here talks to the database. Pure.
 *
 * It mirrors the engine's filters (topic subtree, types, years, papers, used) closely enough for
 * an honest estimate; the engine stays the authority and still explains any shortfall.
 */
import { asDifficulty, type EnginePoolRow } from "./pool";
import { RECENT_YEARS, sessionLabel, suggestedMinutes, type Mix } from "./request";
import { descendantsOf, type TreeIndex } from "./tree";

/** marks, difficulty (0 easy, 1 medium, 2 hard), type, year (0 = unknown), session, paper, used, primary topics, topics. */
export type LiteQ = readonly [marks: number, diff: number, type: number, year: number, session: number, paper: number, used: number, primary: number, tags: readonly number[]];

export type LitePool = {
  q: LiteQ[];
  /** Session names (May/Jun ...) in the order `LiteQ` refers to them. */
  sessions: string[];
  papers: string[];
  /** Question type ids, in the order `LiteQ` refers to them. */
  types: string[];
};

const DIFF_INDEX = { easy: 0, medium: 1, hard: 2 } as const;
const DIFF_KEYS = ["easy", "medium", "hard"] as const;

/** Squeezes engine pool rows into the compact form. `nodeIndex` is a topic's number in the tree. */
export function toLitePool(rows: readonly EnginePoolRow[], nodeIndex: ReadonlyMap<string, number>, typeIds: readonly string[]): LitePool {
  return toLitePoolWithRows(rows, nodeIndex, typeIds).pool;
}

/** Like `toLitePool`, and also the rows that made it in (same order as `pool.q`). */
export function toLitePoolWithRows(
  rows: readonly EnginePoolRow[],
  nodeIndex: ReadonlyMap<string, number>,
  typeIds: readonly string[],
): { pool: LitePool; kept: EnginePoolRow[] } {
  const kept: EnginePoolRow[] = [];
  const sessions: string[] = [];
  const papers: string[] = [];
  const typeAt = new Map(typeIds.map((t, i) => [t, i]));
  const seen = new Set<string>();
  const q: LiteQ[] = [];
  for (const r of rows) {
    const marks = r.total_marks ?? 0;
    if (!r.question_id || seen.has(r.question_id) || !Number.isInteger(marks) || marks <= 0) continue;
    seen.add(r.question_id);
    const label = sessionLabel(r.series);
    let s = -1;
    if (label) {
      s = sessions.indexOf(label);
      if (s < 0) s = sessions.push(label) - 1;
    }
    let p = -1;
    if (r.paper_number) {
      p = papers.indexOf(r.paper_number);
      if (p < 0) p = papers.push(r.paper_number) - 1;
    }
    const topics = Array.isArray(r.topics) ? r.topics : [];
    const primary: number[] = [];
    const other: number[] = [];
    for (const t of topics) {
      const at = t && typeof t.id === "string" ? nodeIndex.get(t.id) : undefined;
      if (at === undefined) continue;
      (t.primary ? primary : other).push(at);
    }
    const type = r.type_ids?.[0] ? (typeAt.get(r.type_ids[0]) ?? -1) : -1;
    q.push([marks, DIFF_INDEX[asDifficulty(r.difficulty)], type, r.year ?? 0, s, p, r.recently_used ? 1 : 0, primary.length, [...primary, ...other]]);
    kept.push(r);
  }
  return { pool: { q, sessions, papers, types: [...typeIds] }, kept };
}

export type LiteFilters = {
  /** Topic numbers the paper must touch (empty = no limit). Already expanded to everything below. */
  include: ReadonlySet<number>;
  /** Topic numbers to leave out (expanded). */
  exclude: ReadonlySet<number>;
  types: ReadonlySet<number>;
  years: ReadonlySet<number>;
  sessions: ReadonlySet<number>;
  papers: ReadonlySet<number>;
  avoidUsed: boolean;
};

export const NO_FILTERS: LiteFilters = {
  include: new Set(),
  exclude: new Set(),
  types: new Set(),
  years: new Set(),
  sessions: new Set(),
  papers: new Set(),
  avoidUsed: false,
};

/** Topic ids -> every topic number at or below them. */
export function expandTopics(index: TreeIndex, ids: readonly string[]): Set<number> {
  const out = new Set<number>();
  for (const id of ids) {
    for (const x of [id, ...descendantsOf(index, id)]) {
      const at = index.indexOf.get(x);
      if (at !== undefined) out.add(at);
    }
  }
  return out;
}

/** Nothing can match this number, so a filter on a value the pool doesn't have empties the pool. */
const NOTHING = -99;

export function filtersFrom(
  pool: LitePool,
  index: TreeIndex,
  pick: {
    include: readonly string[];
    exclude: readonly string[];
    typeIds: readonly string[];
    years: readonly number[];
    sessions: readonly string[];
    papers: readonly string[];
    avoidUsed: boolean;
    /** Keep only the newest years (when no years are picked). */
    recentOnly?: boolean;
  },
): LiteFilters {
  const positions = (list: readonly string[], wanted: readonly string[]): Set<number> => {
    if (wanted.length === 0) return new Set();
    const hit = new Set(wanted.map((w) => list.indexOf(w)).filter((i) => i >= 0));
    return hit.size > 0 ? hit : new Set([NOTHING]);
  };
  let include = expandTopics(index, pick.include);
  if (pick.include.length > 0 && include.size === 0) include = new Set([NOTHING]);
  const years = pick.years.length === 0 && pick.recentOnly ? recentYearsFor(pool) : new Set(pick.years);
  return {
    include,
    exclude: expandTopics(index, pick.exclude),
    types: positions(pool.types, pick.typeIds),
    years,
    sessions: positions(pool.sessions, pick.sessions),
    papers: positions(pool.papers, pick.papers),
    avoidUsed: pick.avoidUsed,
  };
}

export function passes(q: LiteQ, f: LiteFilters): boolean {
  const [, , type, year, session, paper, used, primary, tags] = q;
  if (f.avoidUsed && used) return false;
  if (f.types.size > 0 && !f.types.has(type)) return false;
  if (f.years.size > 0 && !f.years.has(year)) return false;
  if (f.sessions.size > 0 && !f.sessions.has(session)) return false;
  if (f.papers.size > 0 && !f.papers.has(paper)) return false;
  if (f.include.size > 0 && !tags.some((t) => f.include.has(t))) return false;
  if (f.exclude.size > 0) {
    // exclusion is decided on the question's main topics (all of them if none is marked main)
    const judged = primary > 0 ? tags.slice(0, primary) : tags;
    if (judged.some((t) => f.exclude.has(t))) return false;
  }
  return true;
}

export function filterLite(pool: LitePool, f: LiteFilters): LiteQ[] {
  return pool.q.filter((q) => passes(q, f));
}

/** Years that have questions, newest first. */
export function yearsNewestFirst(pool: LitePool): number[] {
  return [...new Set(pool.q.map((q) => q[3]).filter((y) => y > 0))].sort((a, b) => b - a);
}

export type Available = { questions: number; marks: number; avgMarks: number; byDifficulty: Record<(typeof DIFF_KEYS)[number], number> };

export function available(qs: readonly LiteQ[]): Available {
  const byDifficulty = { easy: 0, medium: 0, hard: 0 };
  let marks = 0;
  for (const q of qs) {
    marks += q[0];
    byDifficulty[DIFF_KEYS[q[1]] ?? "medium"] += q[0];
  }
  return { questions: qs.length, marks, avgMarks: qs.length > 0 ? marks / qs.length : 0, byDifficulty };
}

export type EstimateInput = {
  kind: "exam" | "worksheet";
  method: "marks" | "quick" | "mix";
  targetMarks: number | null;
  questionCount: number | null;
  mix: Mix | "any";
};

export type Estimate = {
  available: Available;
  questions: number;
  marks: number;
  minutes: number;
  /** True when the questions that match are enough for what was asked. */
  enough: boolean;
  /** Plain-English reason when they're not. */
  reason: string | null;
};

const m = (n: number) => `${n} ${n === 1 ? "mark" : "marks"}`;

/** What a build would roughly give, from the questions the filters leave. */
export function estimate(qs: readonly LiteQ[], input: EstimateInput): Estimate {
  const av = available(qs);
  const none = (reason: string): Estimate => ({ available: av, questions: 0, marks: 0, minutes: 0, enough: false, reason });
  if (av.questions === 0) return none("no questions match these settings yet.");

  let questions: number;
  let marks: number;
  let enough = true;
  let reason: string | null = null;

  if (input.method === "quick") {
    const want = input.questionCount ?? 0;
    questions = Math.min(want, av.questions);
    marks = Math.round(questions * av.avgMarks);
    if (want > av.questions) {
      enough = false;
      reason = `you asked for ${want} questions, but only ${av.questions} match.`;
    }
  } else {
    const want = input.targetMarks ?? 0;
    marks = Math.min(want, av.marks);
    questions = Math.min(av.questions, Math.max(1, Math.round(marks / av.avgMarks)));
    if (want > av.marks) {
      enough = false;
      reason = `you asked for ${m(want)}, but only ${m(av.marks)} of questions match.`;
    } else if (input.mix !== "any") {
      for (const d of DIFF_KEYS) {
        const need = Math.round((want * input.mix[d]) / 100);
        if (need > av.byDifficulty[d]) {
          enough = false;
          reason = `your mix needs about ${m(need)} of ${d} questions, but only ${m(av.byDifficulty[d])} match.`;
          break;
        }
      }
    }
  }
  return { available: av, questions, marks, minutes: marks > 0 ? suggestedMinutes(marks) : 0, enough, reason };
}

/** Applies the "recent only" spread: with no years picked, keep the newest few. */
export function recentYearsFor(pool: LitePool): Set<number> {
  return new Set(yearsNewestFirst(pool).slice(0, RECENT_YEARS));
}
