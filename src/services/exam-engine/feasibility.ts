/**
 * Feasibility check (docs/exam-engine.md §3.2): before selecting, sum the available marks per
 * difficulty, topic and type and report every target that cannot be met, with numbers and
 * suggested fixes. Also used for the result-stage report of the produced paper.
 */
import { difficultyIndex, unitBucketMarks, type EngineContext } from "./context";
import { cmp, type FilteredPool } from "./pool";
import { DIFFICULTIES, type CandidateUnit, type PoolStats, type Shortfall, type Suggestion } from "./types";

function plural(n: number, word: string): string {
  const r = Math.round(n * 10) / 10;
  return `${r} ${word}${r === 1 ? "" : "s"}`;
}

/** Suggestions that widen the pool, based on which filters actually removed questions. */
export function wideningSuggestions(ctx: EngineContext, stats: PoolStats): Suggestion[] {
  const r = ctx.request;
  const out: Suggestion[] = [];
  const s = r.sources;
  const sourcesSet = !!s && [s.years, s.sessionIds, s.paperNumbers, s.variants].some((x) => x && x.length > 0);
  if (sourcesSet && stats.removed.source > 0) {
    out.push({ code: "WIDEN_SOURCES", message: `Allow more years, sessions or papers (${stats.removed.source} questions are outside the chosen sources).` });
  }
  if (r.topics.include.length > 0 || r.topics.exclude.length > 0) {
    out.push({ code: "ADD_TOPICS", message: "Add more topics or remove topic exclusions." });
  }
  if (r.questionTypes.length > 0 && stats.removed.type > 0) {
    out.push({ code: "ADD_TYPES", message: `Allow more question types (${stats.removed.type} questions have other types).` });
  }
  if (r.excludePreviouslyUsed && stats.removed.previouslyUsed > 0) {
    out.push({ code: "INCLUDE_USED", message: `Include questions you used before (${stats.removed.previouslyUsed} are hidden).` });
  }
  if (r.marksPerQuestion && stats.removed.marks > 0) {
    out.push({ code: "RELAX_MARKS_PER_QUESTION", message: `Widen the marks-per-question range (${stats.removed.marks} questions are outside it).` });
  }
  if (!r.allowParts && stats.removed.parts > 0) {
    out.push({ code: "ALLOW_PARTS", message: "Allow single parts of questions." });
  }
  return out;
}

/** One unit per question: the one with the most marks (whole question on ties). */
function representatives(units: readonly CandidateUnit[]): CandidateUnit[] {
  const best = new Map<string, CandidateUnit>();
  for (const u of units) {
    const cur = best.get(u.questionId);
    if (
      !cur ||
      u.marks > cur.marks ||
      (u.marks === cur.marks && cur.partIds !== null && u.partIds === null) ||
      (u.marks === cur.marks && (cur.partIds === null) === (u.partIds === null) && cmp(u.id, cur.id) < 0)
    ) {
      best.set(u.questionId, u);
    }
  }
  return [...best.values()];
}

/** Which totals in [0, limit] can be made from at most one unit per question (grouped subset sum). */
function reachableTotals(units: readonly CandidateUnit[], base: number, limit: number): Uint8Array {
  const reach = new Uint8Array(limit + 1);
  if (base > limit) return reach;
  reach[base] = 1;
  const byQ = new Map<string, Set<number>>();
  for (const u of units) {
    const s = byQ.get(u.questionId) ?? new Set<number>();
    s.add(u.marks);
    byQ.set(u.questionId, s);
  }
  const next = new Uint8Array(limit + 1);
  for (const marks of byQ.values()) {
    next.set(reach);
    for (const m of marks) {
      for (let s = limit; s >= m; s--) if (reach[s - m]) next[s] = 1;
    }
    reach.set(next);
  }
  return reach;
}

export interface Availability {
  total: number;
  difficulty: number[];
  topics: number[];
  types: number[];
  questions: number;
}

export function availability(ctx: EngineContext, pool: FilteredPool): Availability {
  const reps = [...representatives(pool.candidates), ...pool.locked];
  const difficulty = [0, 0, 0];
  const topics = ctx.buckets.map(() => 0);
  const types = ctx.typeKeys.map(() => 0);
  let total = 0;
  for (const u of reps) {
    total += u.marks;
    difficulty[difficultyIndex(u.difficulty)]! += u.marks;
    for (const [b, m] of unitBucketMarks(ctx, u)) topics[b]! += m;
    const k = ctx.typeKeys.indexOf(u.typeIds[0] ?? "");
    if (k >= 0) types[k]! += u.marks;
  }
  return { total, difficulty, topics, types, questions: reps.length };
}

export function checkFeasibility(ctx: EngineContext, pool: FilteredPool): Shortfall[] {
  const r = ctx.request;
  const out: Shortfall[] = [];
  const widen = wideningSuggestions(ctx, pool.stats);
  const target = ctx.target;

  for (const id of pool.missingLocked) {
    out.push({
      code: "LOCKED_ITEM_MISSING",
      stage: "feasibility",
      scope: "locked",
      key: id,
      requested: 1,
      available: 0,
      message: `Locked item ${id} is no longer in the question bank, so it was dropped.`,
      suggestions: [],
    });
  }
  const lockedMarks = pool.locked.reduce((a, u) => a + u.marks, 0);
  if (lockedMarks > ctx.cap) {
    out.push({
      code: "LOCKED_OVER_TARGET",
      stage: "feasibility",
      scope: "locked",
      requested: ctx.cap,
      available: lockedMarks,
      message: `Locked questions already total ${lockedMarks} marks, more than the allowed ${ctx.cap}.`,
      suggestions: [{ code: "UNLOCK_ITEMS", message: "Unlock or remove some locked questions." }],
    });
  }

  if (pool.candidates.length === 0 && pool.locked.length === 0) {
    out.push({
      code: "EMPTY_POOL",
      stage: "feasibility",
      scope: "pool",
      requested: target,
      available: 0,
      message: `No questions match these settings (${pool.stats.input} in the bank before filtering).`,
      suggestions: widen,
    });
    return out;
  }

  const av = availability(ctx, pool);
  if (av.total < target) {
    out.push({
      code: "TOTAL_MARKS_UNAVAILABLE",
      stage: "feasibility",
      scope: "total",
      requested: target,
      available: av.total,
      message: `Only ${plural(av.total, "mark")} of matching questions are available, but the paper needs ${target}.`,
      suggestions: [{ code: "LOWER_TOTAL", message: `Lower the total to ${av.total} marks.`, value: av.total }, ...widen],
    });
  } else {
    const maxMarks = pool.candidates.reduce((a, u) => Math.max(a, u.marks), 0);
    const limit = target + Math.max(maxMarks, ctx.cap - target);
    const reach = reachableTotals(pool.candidates, lockedMarks, limit);
    let ok = false;
    for (let s = target; s <= ctx.cap && s <= limit; s++) if (reach[s]) ok = true;
    if (!ok && lockedMarks <= ctx.cap) {
      let below = target;
      while (below > 0 && !reach[below]) below--;
      let above = target + 1;
      while (above <= limit && !reach[above]) above++;
      const suggestions: Suggestion[] = [{ code: "LOWER_TOTAL", message: `Use a total of ${below} marks.`, value: below }];
      if (above <= limit) {
        suggestions.push({ code: "ALLOW_OVER", message: `Allow up to ${above - target} extra marks (${above} in total).`, value: above - target });
      }
      out.push({
        code: "EXACT_TOTAL_UNREACHABLE",
        stage: "feasibility",
        scope: "total",
        requested: target,
        available: below,
        message: `No combination of the available questions adds up to exactly ${target} marks; the closest below is ${below}.`,
        suggestions: [...suggestions, ...widen],
      });
    }
  }

  if (ctx.diffTargets && r.difficultyMix !== "any") {
    const mix = r.difficultyMix;
    for (const d of DIFFICULTIES) {
      const need = ctx.diffTargets[d];
      const have = av.difficulty[difficultyIndex(d)]!;
      if (need > 0 && have < need) {
        const pct = Math.floor((have / target) * 100);
        const lower = Math.floor((have * 100) / mix[d]);
        out.push({
          code: "DIFFICULTY_UNAVAILABLE",
          stage: "feasibility",
          scope: "difficulty",
          key: d,
          requested: need,
          available: have,
          message: `Only ${plural(have, "mark")} of ${d} questions are available, but ${need} are needed (${mix[d]}% of ${target}).`,
          suggestions: [
            { code: "CHANGE_DIFFICULTY_MIX", message: `Lower ${d} to at most ${pct}%.`, value: pct },
            { code: "LOWER_TOTAL", message: `Lower the total to ${lower} marks.`, value: lower },
            ...widen,
          ],
        });
      }
    }
  }

  ctx.buckets.forEach((topic, b) => {
    const need = ctx.topicTargets[b]!;
    const have = av.topics[b]!;
    if (need > 0 && have + 1e-9 < need) {
      out.push({
        code: "TOPIC_UNAVAILABLE",
        stage: "feasibility",
        scope: "topic",
        key: topic,
        requested: need,
        available: Math.round(have * 10) / 10,
        message: `Topic ${topic} has only ${plural(have, "mark")} of matching questions, but its share is ${need}.`,
        suggestions: [
          { code: "CHANGE_TOPIC_WEIGHTS", message: `Give topic ${topic} a smaller share.` },
          ...widen,
        ],
      });
    }
  });

  if (ctx.typeTargets) {
    ctx.typeKeys.forEach((type, k) => {
      const need = ctx.typeTargets![k]!;
      const have = av.types[k]!;
      if (need > 0 && have < need) {
        const pct = Math.floor((have / target) * 100);
        out.push({
          code: "TYPE_UNAVAILABLE",
          stage: "feasibility",
          scope: "type",
          key: type,
          requested: need,
          available: have,
          message: `Only ${plural(have, "mark")} of ${type} questions are available, but ${need} are needed.`,
          suggestions: [{ code: "CHANGE_TYPE_MIX", message: `Lower ${type} to at most ${pct}%.`, value: pct }, ...widen],
        });
      }
    });
  }

  const reps = representatives(pool.candidates);
  const lockedCount = pool.locked.length;
  if (ctx.minCount > 0) {
    if (av.questions < ctx.minCount) {
      out.push({
        code: "QUESTION_COUNT_UNAVAILABLE",
        stage: "feasibility",
        scope: "count",
        requested: ctx.minCount,
        available: av.questions,
        message: `Only ${plural(av.questions, "question")} match, but at least ${ctx.minCount} are required.`,
        suggestions: [{ code: "RELAX_QUESTION_COUNT", message: `Ask for at most ${av.questions} questions.`, value: av.questions }, ...widen],
      });
    } else {
      const need = Math.max(0, ctx.minCount - lockedCount);
      const smallest = pool.candidates.map((u) => u.marks).sort((a, b) => a - b);
      const minMarks = lockedMarks + smallest.slice(0, need).reduce((a, b) => a + b, 0);
      if (minMarks > ctx.cap) {
        out.push({
          code: "MIN_COUNT_TOO_HIGH",
          stage: "feasibility",
          scope: "count",
          requested: ctx.minCount,
          available: minMarks,
          message: `${ctx.minCount} questions need at least ${minMarks} marks, more than the ${ctx.cap} allowed.`,
          suggestions: [{ code: "RELAX_QUESTION_COUNT", message: "Ask for fewer questions or allow smaller ones." }],
        });
      }
    }
  }
  if (ctx.maxCount < Number.MAX_SAFE_INTEGER) {
    const slots = Math.max(0, ctx.maxCount - lockedCount);
    const largest = reps.map((u) => u.marks).sort((a, b) => b - a);
    const maxMarks = lockedMarks + largest.slice(0, slots).reduce((a, b) => a + b, 0);
    if (maxMarks < target) {
      out.push({
        code: "MAX_COUNT_TOO_LOW",
        stage: "feasibility",
        scope: "count",
        requested: target,
        available: maxMarks,
        message: `With at most ${ctx.maxCount} questions the paper can reach only ${maxMarks} of ${target} marks.`,
        suggestions: [
          { code: "RELAX_QUESTION_COUNT", message: "Allow more questions." },
          { code: "LOWER_TOTAL", message: `Lower the total to ${maxMarks} marks.`, value: maxMarks },
        ],
      });
    }
  }
  return out;
}

/** Result-stage shortfall for a finished paper. */
export function resultShortfall(ctx: EngineContext, stats: PoolStats, totalMarks: number, count: number): Shortfall[] {
  const out: Shortfall[] = [];
  if (totalMarks < ctx.target) {
    out.push({
      code: "TOTAL_UNDER_TARGET",
      stage: "result",
      scope: "total",
      requested: ctx.target,
      available: totalMarks,
      message: `The paper has ${totalMarks} of the requested ${ctx.target} marks.`,
      suggestions: [
        { code: "LOWER_TOTAL", message: `Use ${totalMarks} marks as the total.`, value: totalMarks },
        ...wideningSuggestions(ctx, stats),
      ],
    });
  }
  if (count < ctx.minCount) {
    out.push({
      code: "MIN_COUNT_NOT_MET",
      stage: "result",
      scope: "count",
      requested: ctx.minCount,
      available: count,
      message: `The paper has ${plural(count, "question")}, fewer than the minimum of ${ctx.minCount}.`,
      suggestions: [{ code: "RELAX_QUESTION_COUNT", message: `Ask for at least ${count} questions.`, value: count }],
    });
  }
  return out;
}
