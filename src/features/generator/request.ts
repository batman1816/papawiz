/**
 * What the paper builder sends to the server, and how it becomes an exam-engine request.
 * Pure and shared by the client form and the server action.
 */
import { z } from "zod";
import type { GenerateRequestInput, Ordering } from "@/services/exam-engine";

export type Mix = { easy: number; medium: number; hard: number };

/** The ids stay as they are (saved papers use them). The label is the joke, so `sub` always says what it does. */
export const MIX_PRESETS = [
  { id: "chill", label: "chill", emoji: "😌", sub: "half the marks are easy", mix: { easy: 50, medium: 35, hard: 15 } },
  { id: "balanced", label: "balanced", emoji: "⚖️", sub: "some of everything", mix: { easy: 30, medium: 40, hard: 30 } },
  { id: "sweaty", label: "sweaty", emoji: "🥵", sub: "half the marks are hard", mix: { easy: 15, medium: 35, hard: 50 } },
] as const satisfies ReadonlyArray<{ id: string; label: string; emoji: string; sub: string; mix: Mix }>;

/** Lengths offered as one press each; any other number can be typed. */
export const LENGTHS = [
  { id: "short", label: "short", marks: 20 },
  { id: "normal", label: "normal", marks: 40 },
  { id: "long", label: "long", marks: 60 },
  { id: "full", label: "full", marks: 80 },
] as const;

export const ORDERINGS: ReadonlyArray<{ id: Ordering; label: string }> = [
  { id: "progressive", label: "easy to hard" },
  { id: "by_topic", label: "by topic" },
  { id: "by_type", label: "by question type" },
  { id: "random", label: "shuffled" },
];

export const KINDS = [
  { id: "exam", label: "exam paper", sub: "has a cover page and a time limit" },
  { id: "worksheet", label: "worksheet", sub: "no cover page and no time limit" },
] as const;

export const SPREADS = [
  { id: "balanced", label: "balanced", sub: "spread across topics" },
  { id: "hardest", label: "mostly hard", sub: "more of the hard ones" },
  { id: "recent", label: "recent only", sub: "the latest 3 years" },
] as const;

/** `hardest` spread: the mix of marks it asks the engine for. */
export const HARDEST_MIX: Mix = { easy: 10, medium: 30, hard: 60 };
/** How many of the newest years `recent` keeps. */
export const RECENT_YEARS = 3;

export const LIMITS = {
  title: 120,
  minMarks: 1,
  maxMarks: 400,
  minMinutes: 5,
  maxMinutes: 480,
  minQuestions: 1,
  maxQuestions: 60,
  maxPicked: 150,
  maxSeed: 2_147_483_647,
} as const;

/** The exam boards' sessions in one set of names (their data says "Jun", "May/June", "m" ...). */
export const SESSION_LABELS = ["May/Jun", "Oct/Nov", "Feb/Mar", "Jan"] as const;

export function sessionLabel(series: string | null | undefined): string | null {
  const s = (series ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/may|jun/.test(s)) return "May/Jun";
  if (/oct|nov/.test(s)) return "Oct/Nov";
  if (/feb|mar/.test(s)) return "Feb/Mar";
  if (/jan/.test(s)) return "Jan";
  return (series ?? "").trim();
}

const uuid = z.guid({ error: "that id doesn't look right." });
const pct = z.number().int().min(0).max(100);

export const BuilderInputSchema = z
  .object({
    syllabusId: uuid,
    title: z
      .string()
      .trim()
      .min(1, { error: "give your paper a name." })
      .max(LIMITS.title, { error: `keep the name under ${LIMITS.title} characters.` }),
    /** An exam paper has a time limit; a worksheet doesn't need one. */
    kind: z.enum(["exam", "worksheet"]).default("exam"),
    /** Which way the paper is sized: by marks, by number of questions, or by difficulty mix. */
    method: z.enum(["marks", "quick", "mix"]).default("marks"),
    durationMinutes: z
      .number({ error: "enter the time in minutes." })
      .int({ error: "use whole minutes." })
      .min(LIMITS.minMinutes, { error: `at least ${LIMITS.minMinutes} minutes.` })
      .max(LIMITS.maxMinutes, { error: `at most ${LIMITS.maxMinutes} minutes.` })
      .nullable()
      .default(null),
    targetMarks: z
      .number({ error: "enter the total marks." })
      .int({ error: "use a whole number of marks." })
      .min(LIMITS.minMarks, { error: "at least 1 mark." })
      .max(LIMITS.maxMarks, { error: `at most ${LIMITS.maxMarks} marks.` })
      .nullable()
      .default(null),
    /** How many questions (quick random). */
    questionCount: z
      .number({ error: "enter how many questions." })
      .int({ error: "use a whole number of questions." })
      .min(LIMITS.minQuestions, { error: "at least 1 question." })
      .max(LIMITS.maxQuestions, { error: `at most ${LIMITS.maxQuestions} questions.` })
      .nullable()
      .default(null),
    /** Quick random: balanced across topics, hardest first, or recent years only. */
    spread: z.enum(["balanced", "hardest", "recent"]).default("balanced"),
    allowOverBy: z.number().int().min(0).max(50).default(0),
    mix: z.union([z.literal("any"), z.object({ easy: pct, medium: pct, hard: pct })]),
    types: z.array(uuid).max(20).default([]),
    include: z.array(uuid).max(500).default([]),
    exclude: z.array(uuid).max(500).default([]),
    years: z.array(z.number().int().min(1990).max(2100)).max(60).default([]),
    /** Session names as `sessionLabel` gives them (May/Jun, Oct/Nov, Feb/Mar, Jan). */
    sessions: z.array(z.string().trim().min(1).max(24)).max(12).default([]),
    papers: z.array(z.string().trim().min(1).max(24)).max(60).default([]),
    avoidUsed: z.boolean().default(false),
    ordering: z.enum(["progressive", "by_topic", "by_type", "random"]).default("progressive"),
    seed: z.number().int().min(0).max(LIMITS.maxSeed).nullable().default(null),
    /** Keep a paper that came out short instead of adjusting. */
    accept: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "exam" && v.durationMinutes === null) {
      ctx.addIssue({ code: "custom", path: ["durationMinutes"], message: "enter the time in minutes." });
    }
    if (v.method === "quick") {
      if (v.questionCount === null) ctx.addIssue({ code: "custom", path: ["questionCount"], message: "enter how many questions." });
    } else if (v.targetMarks === null) {
      ctx.addIssue({ code: "custom", path: ["targetMarks"], message: v.kind === "worksheet" ? "enter roughly how many marks." : "enter the total marks." });
    }
    if (v.method === "mix" && v.mix === "any") {
      ctx.addIssue({ code: "custom", path: ["mix"], message: "pick a difficulty mix." });
    }
    if (v.mix !== "any") {
      const sum = v.mix.easy + v.mix.medium + v.mix.hard;
      if (sum !== 100) {
        ctx.addIssue({ code: "custom", path: ["mix"], message: `easy + medium + hard is ${sum}%. make it 100%.` });
      }
    }
    if (v.include.some((id) => v.exclude.includes(id))) {
      ctx.addIssue({ code: "custom", path: ["include"], message: "a topic can't be both in and skipped." });
    }
  });

export type BuilderInput = z.input<typeof BuilderInputSchema>;
export type BuilderValues = z.output<typeof BuilderInputSchema>;

/** A paper made of exactly the questions the user ticked (choosing questions, or an opened past paper). */
export const PickedInputSchema = z
  .object({
    syllabusId: uuid,
    title: z
      .string()
      .trim()
      .min(1, { error: "give your paper a name." })
      .max(LIMITS.title, { error: `keep the name under ${LIMITS.title} characters.` }),
    kind: z.enum(["exam", "worksheet"]).default("exam"),
    mode: z.enum(["pick", "yearwise"]).default("pick"),
    durationMinutes: z
      .number({ error: "enter the time in minutes." })
      .int({ error: "use whole minutes." })
      .min(LIMITS.minMinutes, { error: `at least ${LIMITS.minMinutes} minutes.` })
      .max(LIMITS.maxMinutes, { error: `at most ${LIMITS.maxMinutes} minutes.` })
      .nullable()
      .default(null),
    questionIds: z
      .array(uuid)
      .min(1, { error: "tick at least one question." })
      .max(LIMITS.maxPicked, { error: `pick at most ${LIMITS.maxPicked} questions.` }),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "exam" && v.durationMinutes === null) {
      ctx.addIssue({ code: "custom", path: ["durationMinutes"], message: "enter the time in minutes." });
    }
    if (new Set(v.questionIds).size !== v.questionIds.length) {
      ctx.addIssue({ code: "custom", path: ["questionIds"], message: "a question is in the list twice." });
    }
  });

export type PickedInput = z.input<typeof PickedInputSchema>;

/** Facts about the pool the server knows and the request can't: used by quick random. */
export type RequestContext = {
  /** Average marks of a matching question (sizes the mark target of a "how many questions" build). */
  avgMarks: number;
  /** Years that have questions, newest first (for the "recent only" spread). */
  yearsNewestFirst: number[];
};

/** The mix and years the engine actually gets once the quick-random spread is applied. */
export function effectiveFilters(v: BuilderValues, ctx: RequestContext): { mix: Mix | "any"; years: number[] } {
  const quick = v.method === "quick";
  const mix = quick && v.spread === "hardest" ? HARDEST_MIX : v.mix;
  let years = [...new Set(v.years)].sort((a, b) => a - b);
  if (quick && v.spread === "recent" && years.length === 0) {
    years = ctx.yearsNewestFirst.slice(0, RECENT_YEARS).sort((a, b) => a - b);
  }
  return { mix, years };
}

/** The mark target the engine is given. A "how many questions" build aims at count x average marks. */
export function engineTargetMarks(v: BuilderValues, ctx: RequestContext): number {
  if (v.method === "quick") {
    const n = v.questionCount ?? LIMITS.minQuestions;
    return Math.min(2000, Math.max(n, Math.round(n * Math.max(1, ctx.avgMarks))));
  }
  return v.targetMarks ?? LIMITS.minMarks;
}

/** The engine request for a validated builder input. Whole questions only (`allowParts: false`). */
export function toEngineRequest(
  v: BuilderValues,
  syllabusVersionId: string,
  seed: number,
  ctx: RequestContext = { avgMarks: 4, yearsNewestFirst: [] },
): GenerateRequestInput {
  const { mix, years } = effectiveFilters(v, ctx);
  const sources: NonNullable<GenerateRequestInput["sources"]> = {};
  if (years.length > 0) sources.years = years;
  if (v.papers.length > 0) sources.paperNumbers = [...new Set(v.papers)].sort();
  const target = engineTargetMarks(v, ctx);
  const quick = v.method === "quick";
  return {
    syllabusVersionId,
    title: v.title,
    durationMinutes: v.durationMinutes ?? suggestedMinutes(target),
    targetMarks: target,
    // a "how many questions" build lands near the target, either side of it
    allowOverBy: quick ? Math.min(200, Math.ceil(target * 0.6)) : v.allowOverBy,
    topics: { include: [...new Set(v.include)], exclude: [...new Set(v.exclude)] },
    questionTypes: [...new Set(v.types)],
    difficultyMix: mix,
    questionCount: quick ? { min: v.questionCount ?? 1, max: v.questionCount ?? 1 } : undefined,
    sources: Object.keys(sources).length > 0 ? sources : undefined,
    excludePreviouslyUsed: v.avoidUsed,
    allowParts: false,
    ordering: v.ordering,
    seed,
    lockedItems: [],
  };
}

/**
 * Did the build come out short of what was asked? Exam: under the marks. Worksheet by marks: under
 * 80% of the rough total. By number of questions: fewer questions than asked. Nothing at all: always.
 */
export function isShortResult(v: Pick<BuilderValues, "kind" | "method" | "targetMarks" | "questionCount">, totalMarks: number, count: number): boolean {
  if (count === 0) return true;
  if (v.method === "quick") return count < (v.questionCount ?? 1);
  const target = v.targetMarks ?? 0;
  return v.kind === "worksheet" ? totalMarks < Math.ceil(target * 0.8) : totalMarks < target;
}

/** A suggested exam time: about 1.2 minutes a mark, rounded to 5 minutes. */
export function suggestedMinutes(marks: number): number {
  const m = Math.round((marks * 1.2) / 5) * 5;
  return Math.min(LIMITS.maxMinutes, Math.max(LIMITS.minMinutes, m));
}

/** First error message per top-level field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
