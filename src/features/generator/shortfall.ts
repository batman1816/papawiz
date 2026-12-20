/**
 * The engine's shortfall report in plain words, plus one-tap fixes the builder can apply.
 * Pure: names for topics and types are passed in.
 */
import type { Shortfall, SuggestionCode } from "@/services/exam-engine";

export type Names = {
  topic?: (id: string) => string | undefined;
  type?: (id: string) => string | undefined;
};

export type PlainShortfall = { code: Shortfall["code"]; text: string };

/** A change the builder can make for the user. Only fixes that exist in the builder UI. */
export type Fix =
  | { kind: "lowerTotal"; marks: number; label: string }
  | { kind: "allowOver"; extra: number; label: string }
  | { kind: "anyDifficulty"; label: string }
  | { kind: "allTopics"; label: string }
  | { kind: "anyType"; label: string }
  | { kind: "allSources"; label: string }
  | { kind: "includeUsed"; label: string }
  | { kind: "fewerQuestions"; count: number; label: string };

const marks = (n: number) => `${fmt(n)} ${n === 1 ? "mark" : "marks"}`;
const questions = (n: number) => `${n} ${n === 1 ? "question" : "questions"}`;

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** One shortfall as a short, clear, lowercase sentence. */
export function explainShortfall(s: Shortfall, names: Names = {}): string {
  const topic = s.key ? (names.topic?.(s.key) ?? "one topic") : "one topic";
  const type = s.key ? (names.type?.(s.key)?.toLowerCase() ?? "that type of") : "that type of";
  switch (s.code) {
    case "EMPTY_POOL":
      return "no questions match these settings yet. try more topics, years, papers or question types.";
    case "TOTAL_MARKS_UNAVAILABLE":
      return `you asked for ${marks(s.requested)}, but only ${marks(s.available)} of questions match your settings.`;
    case "EXACT_TOTAL_UNREACHABLE":
      return `no mix of questions adds up to exactly ${marks(s.requested)}. the closest we can get without going over is ${marks(s.available)}.`;
    case "DIFFICULTY_UNAVAILABLE":
      return s.available === 0
        ? `your mix needs ${marks(s.requested)} of ${s.key ?? "some"} questions, but none match.`
        : `your mix needs ${marks(s.requested)} of ${s.key ?? "some"} questions, but only ${marks(s.available)} of them match.`;
    case "TOPIC_UNAVAILABLE":
      return `“${topic}” has only ${marks(s.available)} of questions, but its fair share is ${marks(s.requested)}. other topics fill the gap.`;
    case "TYPE_UNAVAILABLE":
      return `you need ${marks(s.requested)} of ${type} questions, but only ${marks(s.available)} match.`;
    case "QUESTION_COUNT_UNAVAILABLE":
      return `only ${questions(s.available)} match your settings.`;
    case "MIN_COUNT_TOO_HIGH":
    case "MAX_COUNT_TOO_LOW":
    case "MIN_COUNT_NOT_MET":
      return s.message.charAt(0).toLowerCase() + s.message.slice(1);
    case "LOCKED_ITEM_MISSING":
      return "a locked question isn't in the bank anymore, so it was dropped.";
    case "LOCKED_OVER_TARGET":
      return `your locked questions already add up to ${marks(s.available)}, more than the ${marks(s.requested)} allowed. unlock some first.`;
    case "TOTAL_UNDER_TARGET":
      return `this paper has ${marks(s.available)} of the ${marks(s.requested)} you asked for. we never pad papers with filler, so it stops there.`;
    default:
      return s.message;
  }
}

export function explainAll(list: readonly Shortfall[], names: Names = {}): PlainShortfall[] {
  const seen = new Set<string>();
  const out: PlainShortfall[] = [];
  for (const s of list) {
    const text = explainShortfall(s, names);
    if (seen.has(text)) continue;
    seen.add(text);
    out.push({ code: s.code, text });
  }
  return out;
}

/**
 * Fixes from the engine's suggestions, first one per kind. `current` is what the user asked
 * for, so a "lower the total" that isn't lower (or is 0) is dropped.
 */
export function fixesFrom(
  list: readonly Shortfall[],
  current: {
    targetMarks: number;
    allowOverBy: number;
    mixIsAny: boolean;
    hasTopicFilter: boolean;
    hasTypeFilter: boolean;
    hasSourceFilter: boolean;
    avoidUsed: boolean;
    /** A "how many questions" build: marks fixes make no sense, "fewer questions" does. */
    questions?: { asked: number; got: number };
  },
): Fix[] {
  const out = new Map<Fix["kind"], Fix>();
  const add = (f: Fix) => {
    if (!out.has(f.kind)) out.set(f.kind, f);
  };
  const handle = (code: SuggestionCode, value: number | undefined) => {
    switch (code) {
      case "LOWER_TOTAL":
        if (value !== undefined && value > 0 && value < current.targetMarks) {
          add({ kind: "lowerTotal", marks: value, label: `make it ${marks(value)}` });
        }
        break;
      case "ALLOW_OVER":
        if (value !== undefined && value > current.allowOverBy && value <= 50) {
          add({ kind: "allowOver", extra: value, label: `allow ${value} extra ${value === 1 ? "mark" : "marks"} (${current.targetMarks + value} total)` });
        }
        break;
      case "CHANGE_DIFFICULTY_MIX":
        if (!current.mixIsAny) add({ kind: "anyDifficulty", label: "any difficulty" });
        break;
      case "ADD_TOPICS":
        if (current.hasTopicFilter) add({ kind: "allTopics", label: "use all topics" });
        break;
      case "ADD_TYPES":
      case "CHANGE_TYPE_MIX":
        if (current.hasTypeFilter) add({ kind: "anyType", label: "any question type" });
        break;
      case "WIDEN_SOURCES":
        if (current.hasSourceFilter) add({ kind: "allSources", label: "use every year & paper" });
        break;
      case "INCLUDE_USED":
        if (current.avoidUsed) add({ kind: "includeUsed", label: "include questions i've used" });
        break;
      default:
        // Topic weights, question-count bounds, parts and locks are not part of the builder.
        break;
    }
  };
  for (const s of list) for (const sug of s.suggestions) handle(sug.code, sug.value);
  if (current.questions) {
    out.delete("lowerTotal");
    out.delete("allowOver");
    const { asked, got } = current.questions;
    if (got > 0 && got < asked) out.set("fewerQuestions", { kind: "fewerQuestions", count: got, label: `make it ${questions(got)}` });
  }
  return [...out.values()];
}

/** Shortfalls that mean the paper came out with fewer marks than asked (or none at all). */
export function isShort(totalMarks: number, targetMarks: number): boolean {
  return totalMarks < targetMarks;
}
