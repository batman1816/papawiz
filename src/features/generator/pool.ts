/**
 * Turns `engine_pool` rows into the exam engine's candidate units. Pure: no database here.
 *
 * Question assets are whole-question crops, so only whole questions can be printed. We never
 * build part units (`partIds` stays null), and the request always has `allowParts: false`.
 */
import type { CandidateUnit, Difficulty } from "@/services/exam-engine";

export type PoolTopic = { id: string; path: string; primary: boolean };

/** One row of `rpc/engine_pool` (see supabase/migrations/..._production_layer.sql). */
export type EnginePoolRow = {
  question_id: string;
  exam_paper_id: string | null;
  question_number: string | null;
  total_marks: number | null;
  difficulty: string | null;
  difficulty_rank: number | null;
  type_ids: string[] | null;
  topics: PoolTopic[] | null;
  content_hash: string | null;
  duplicate_of_id: string | null;
  year: number | null;
  session_id: string | null;
  series: string | null;
  paper_number: string | null;
  variant: string | null;
  recently_used: boolean | null;
  parts: unknown;
};

const DIFFS: readonly Difficulty[] = ["easy", "medium", "hard"];

export function asDifficulty(value: string | null): Difficulty {
  return value && (DIFFS as readonly string[]).includes(value) ? (value as Difficulty) : "medium";
}

/** One unit per whole question. Rows without positive integer marks are skipped. */
export function toCandidateUnits(rows: readonly EnginePoolRow[]): CandidateUnit[] {
  const units: CandidateUnit[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.question_id || seen.has(r.question_id)) continue;
    const marks = r.total_marks ?? 0;
    if (!Number.isInteger(marks) || marks <= 0) continue;
    seen.add(r.question_id);
    const topics = Array.isArray(r.topics) ? r.topics.filter((t) => t && typeof t.id === "string") : [];
    const topicPaths: Record<string, string> = {};
    for (const t of topics) topicPaths[t.id] = typeof t.path === "string" && t.path ? t.path : t.id.replace(/-/g, "_");
    const difficulty = asDifficulty(r.difficulty);
    units.push({
      id: r.question_id,
      questionId: r.question_id,
      parentQuestionId: null,
      partIds: null,
      marks,
      difficulty,
      difficultyRank: r.difficulty_rank ?? DIFFS.indexOf(difficulty) + 1,
      typeIds: (r.type_ids ?? []).filter((t): t is string => typeof t === "string"),
      topicMarks: {},
      topicPaths,
      primaryTopicIds: topics.filter((t) => t.primary).map((t) => t.id),
      contentHash: r.content_hash,
      duplicateGroup: r.duplicate_of_id,
      year: r.year,
      sessionId: r.session_id,
      paperNumber: r.paper_number,
      variant: r.variant,
      recentlyUsed: Boolean(r.recently_used),
    });
  }
  return units;
}

export type PoolSummary = {
  questions: number;
  marks: number;
  used: number;
  /** type id -> questions and marks (primary type). */
  types: Record<string, { questions: number; marks: number }>;
  difficulty: Record<Difficulty, number>;
};

export function summarisePool(units: readonly CandidateUnit[]): PoolSummary {
  const out: PoolSummary = { questions: 0, marks: 0, used: 0, types: {}, difficulty: { easy: 0, medium: 0, hard: 0 } };
  for (const u of units) {
    out.questions++;
    out.marks += u.marks;
    if (u.recentlyUsed) out.used++;
    out.difficulty[u.difficulty] += u.marks;
    const t = u.typeIds[0];
    if (t) {
      const cur = out.types[t] ?? { questions: 0, marks: 0 };
      cur.questions++;
      cur.marks += u.marks;
      out.types[t] = cur;
    }
  }
  return out;
}

export type TreeNode = { id: string; parent_id: string | null };

/** ltree paths of syllabus nodes, built like the database trigger does (id with '-' -> '_'). */
export function nodePathsFromTree(nodes: readonly TreeNode[]): Record<string, string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const memo = new Map<string, string>();
  const pathOf = (id: string, depth = 0): string => {
    const known = memo.get(id);
    if (known) return known;
    const node = byId.get(id);
    const label = id.replace(/-/g, "_");
    const parent = node?.parent_id;
    const path = parent && byId.has(parent) && depth < 32 ? `${pathOf(parent, depth + 1)}.${label}` : label;
    memo.set(id, path);
    return path;
  };
  const out: Record<string, string> = {};
  for (const n of nodes) out[n.id] = pathOf(n.id);
  return out;
}
