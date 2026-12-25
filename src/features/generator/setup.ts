/**
 * The rules of the builder form that need no React: how the choices become an engine method, what is
 * wrong with them, and where on the page each problem can be fixed. Pure.
 */
import { LIMITS, MIX_PRESETS, type BuilderInput, type Mix } from "./request";
import type { Kind } from "./types";

export type MixMode = "chill" | "balanced" | "sweaty" | "any" | "custom";
/** Sized by a mark total, or by a number of questions. */
export type Sizing = "marks" | "questions";
export type FieldKey = "title" | "marks" | "count" | "duration" | "mix" | "seed";

/** The element that gets the focus when a field has a problem. */
export const FIELD_IDS: Record<FieldKey, string> = { title: "title", marks: "marks", count: "count", duration: "duration", mix: "mix-easy", seed: "seed" };

/** Everything except the marks lives inside "more options", which has to be opened first. */
export const isInMoreOptions = (key: FieldKey) => key !== "marks";

/** The server names a few fields differently. */
const SERVER_FIELDS: Record<string, FieldKey> = { title: "title", targetMarks: "marks", questionCount: "count", durationMinutes: "duration", mix: "mix", seed: "seed" };
export const fieldFromServer = (errors: Record<string, string>): FieldKey | null => {
  for (const key of Object.keys(errors)) if (SERVER_FIELDS[key]) return SERVER_FIELDS[key];
  return null;
};

export function methodOf(sizing: Sizing, mixMode: MixMode): NonNullable<BuilderInput["method"]> {
  if (sizing === "questions") return "quick";
  return mixMode === "custom" ? "mix" : "marks";
}

export function mixOf(sizing: Sizing, mode: MixMode, custom: Mix): Mix | "any" {
  // with a number of questions, the "spread" option decides instead
  if (sizing === "questions" || mode === "any") return "any";
  if (mode === "custom") return custom;
  return MIX_PRESETS.find((p) => p.id === mode)!.mix;
}

export type SetupValues = {
  kind: Kind;
  sizing: Sizing;
  title: string;
  marks: number | "";
  count: number | "";
  /** The time that would be sent ("" = none). */
  duration: number | "";
  mixMode: MixMode;
  custom: Mix;
  seed: string;
};

export function setupErrors(v: SetupValues): Partial<Record<FieldKey, string>> {
  const out: Partial<Record<FieldKey, string>> = {};
  const outside = (n: number | "", min: number, max: number) => n === "" || n < min || n > max;
  if (v.sizing === "marks" && outside(v.marks, LIMITS.minMarks, LIMITS.maxMarks)) out.marks = `type a number between ${LIMITS.minMarks} and ${LIMITS.maxMarks}.`;
  if (!v.title.trim()) out.title = "give your paper a name.";
  if (v.sizing === "questions" && outside(v.count, LIMITS.minQuestions, LIMITS.maxQuestions)) out.count = `type a number between ${LIMITS.minQuestions} and ${LIMITS.maxQuestions}.`;
  if (v.kind === "exam" && outside(v.duration, LIMITS.minMinutes, LIMITS.maxMinutes)) out.duration = `type a time between ${LIMITS.minMinutes} and ${LIMITS.maxMinutes} minutes.`;
  if (v.kind === "worksheet" && v.duration !== "" && outside(v.duration, LIMITS.minMinutes, LIMITS.maxMinutes)) out.duration = `leave it empty, or type ${LIMITS.minMinutes} to ${LIMITS.maxMinutes} minutes.`;
  const sum = v.custom.easy + v.custom.medium + v.custom.hard;
  if (v.sizing === "marks" && v.mixMode === "custom" && sum !== 100) out.mix = `easy + medium + hard is ${sum}%. make it 100%.`;
  if (v.seed && !/^\d{1,10}$/.test(v.seed)) out.seed = "the seed is a whole number, or leave it empty.";
  return out;
}
