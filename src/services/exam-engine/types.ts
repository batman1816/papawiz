/**
 * Public types of the free past-paper exam engine (Engine 1).
 * See docs/exam-engine.md. The engine is pure: no database, network, clock or Math.random.
 */
import type { GenerateRequest, GenerateRequestInput } from "./schema";

export type { GenerateRequest, GenerateRequestInput };

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export type Ordering = "progressive" | "by_topic" | "by_type" | "random";

/**
 * One selectable unit: a whole question (with all its parts) or, when `allowParts` is on,
 * a part flagged `selectable_alone`. Built by the data layer from one metadata query.
 */
export interface CandidateUnit {
  /** Unique unit id. For a whole question this is usually the question id. */
  id: string;
  /** The question this unit belongs to (for part units: the parent question). */
  questionId: string;
  /** Set for part units (equal to `questionId`), null for whole questions. */
  parentQuestionId: string | null;
  /** null = the whole question; otherwise the included part ids. */
  partIds: string[] | null;
  /** Positive integer marks of the unit (sum of included part marks). */
  marks: number;
  difficulty: Difficulty;
  /** 1 = easiest (difficulty_levels.rank). */
  difficultyRank: number;
  /** Question type ids; the first is the primary type used for filters, targets and summaries. */
  typeIds: string[];
  /**
   * syllabus node id -> marks counted towards that node (split by part topics, or equally).
   * If the values do not sum to `marks` the engine rescales them proportionally.
   */
  topicMarks: Record<string, number>;
  /**
   * syllabus node id -> ltree-like path ("root.child.node", labels joined by '.').
   * Used for subtree checks (`<@`).
   */
  topicPaths: Record<string, string>;
  /** Primary topics (exclusion is decided on these). Empty = every topic counts as primary. */
  primaryTopicIds: string[];
  contentHash: string | null;
  /** e.g. `duplicate_of_id` of the question; units sharing a hash or group are duplicates. */
  duplicateGroup: string | null;
  year: number | null;
  sessionId: string | null;
  paperNumber: string | null;
  variant: string | null;
  /** In the user's question history (excluded when `excludePreviouslyUsed`, otherwise penalised). */
  recentlyUsed: boolean;
  /** Optional, normally guaranteed by the SQL query; checked defensively when present. */
  status?: string;
  licenceStatus?: string;
  syllabusValid?: boolean;
  /** Optional: question/part labels for display ("1(c)(ii)"). Passed through untouched. */
  partLabels?: string[];
}

/** Tunable weights of the cost function (docs/exam-engine.md §3.4). */
export interface CostWeights {
  /** Per mark below targetMarks. */
  total: number;
  /** Per mark above targetMarks (only reachable with allowOverBy). */
  over: number;
  /** Per mark of difficulty deviation. */
  difficulty: number;
  /** Per mark of topic deviation. */
  topic: number;
  /** Per chosen topic with no marks. */
  cover: number;
  /** Per mark of type-mix deviation. */
  type: number;
  /** Per recently used unit (when not excluded outright). */
  reuse: number;
  /** Per question below questionCount.min. */
  countMin: number;
}

export interface EngineOptions {
  /** Paths of syllabus nodes (id -> ltree path); merged with the paths found in the pool. */
  nodePaths?: Record<string, string>;
  /** Type ids treated as multiple choice by `progressive` ordering. */
  mcqTypeIds?: string[];
  weights?: Partial<CostWeights>;
  restarts?: number;
  improveIterations?: number;
}

export type ShortfallCode =
  | "EMPTY_POOL"
  | "TOTAL_MARKS_UNAVAILABLE"
  | "EXACT_TOTAL_UNREACHABLE"
  | "DIFFICULTY_UNAVAILABLE"
  | "TOPIC_UNAVAILABLE"
  | "TYPE_UNAVAILABLE"
  | "QUESTION_COUNT_UNAVAILABLE"
  | "MIN_COUNT_TOO_HIGH"
  | "MAX_COUNT_TOO_LOW"
  | "LOCKED_ITEM_MISSING"
  | "LOCKED_OVER_TARGET"
  | "TOTAL_UNDER_TARGET"
  | "MIN_COUNT_NOT_MET";

export type SuggestionCode =
  | "LOWER_TOTAL"
  | "ALLOW_OVER"
  | "WIDEN_SOURCES"
  | "ADD_TOPICS"
  | "ADD_TYPES"
  | "CHANGE_DIFFICULTY_MIX"
  | "CHANGE_TOPIC_WEIGHTS"
  | "CHANGE_TYPE_MIX"
  | "INCLUDE_USED"
  | "ALLOW_PARTS"
  | "RELAX_MARKS_PER_QUESTION"
  | "RELAX_QUESTION_COUNT"
  | "UNLOCK_ITEMS";

export interface Suggestion {
  code: SuggestionCode;
  message: string;
  /** Suggested value, e.g. a new total or percentage, when meaningful. */
  value?: number;
}

export interface Shortfall {
  code: ShortfallCode;
  /** `feasibility` = found before selecting; `result` = the produced paper misses it. */
  stage: "feasibility" | "result";
  scope: "pool" | "total" | "difficulty" | "topic" | "type" | "count" | "locked";
  /** Difficulty, topic id, type id or unit id the shortfall is about. */
  key?: string;
  requested: number;
  available: number;
  message: string;
  suggestions: Suggestion[];
}

export interface PaperItem {
  /** 1-based question number in the paper. */
  number: number;
  unitId: string;
  questionId: string;
  partIds: string[] | null;
  partLabels?: string[];
  marks: number;
  difficulty: Difficulty;
  typeId: string | null;
  topicIds: string[];
  locked: boolean;
  recentlyUsed: boolean;
  /** durationMinutes × marks / totalMarks, rounded to 0.1 min. */
  suggestedMinutes: number;
}

export interface MarkSummaryRow {
  key: string;
  /** null when the request sets no target for this dimension. */
  targetMarks: number | null;
  marks: number;
}

export interface PaperTotals {
  targetMarks: number;
  totalMarks: number;
  questionCount: number;
  /** Marks above targetMarks (0 unless allowOverBy was used). */
  overBy: number;
  /** Marks still missing below targetMarks. */
  underBy: number;
}

export interface PaperSummary {
  difficulty: MarkSummaryRow[];
  topics: MarkSummaryRow[];
  /** Marks of items that fall in none of the chosen topics. */
  unassignedTopicMarks: number;
  types: MarkSummaryRow[];
}

export interface PoolStats {
  input: number;
  candidates: number;
  questions: number;
  removed: Record<RemovalReason, number>;
}

export type RemovalReason =
  | "invalid"
  | "ineligible"
  | "parts"
  | "topic"
  | "type"
  | "source"
  | "marks"
  | "previouslyUsed"
  | "duplicate"
  | "excluded";

export interface GenerateResult {
  engineVersion: string;
  seed: number;
  ordering: Ordering;
  items: PaperItem[];
  totals: PaperTotals;
  summary: PaperSummary;
  shortfall: Shortfall[];
  stats: { pool: PoolStats; cost: number; restarts: number };
}
