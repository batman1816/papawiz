/**
 * What the paper builder sends to the server, and how it becomes an exam-engine request.
 * Pure and shared by the client form and the server action.
 */
import { z } from "zod";
import type { GenerateRequestInput, Ordering } from "@/services/exam-engine";

export type Mix = { easy: number; medium: number; hard: number };

export const MIX_PRESETS = [
  { id: "chill", label: "chill", emoji: "😌", mix: { easy: 50, medium: 35, hard: 15 } },
  { id: "balanced", label: "balanced", emoji: "⚖️", mix: { easy: 30, medium: 40, hard: 30 } },
  { id: "sweaty", label: "sweaty", emoji: "🥵", mix: { easy: 15, medium: 35, hard: 50 } },
] as const satisfies ReadonlyArray<{ id: string; label: string; emoji: string; mix: Mix }>;

export const ORDERINGS: ReadonlyArray<{ id: Ordering; label: string }> = [
  { id: "progressive", label: "easy → hard" },
  { id: "by_topic", label: "by topic" },
  { id: "by_type", label: "by question type" },
  { id: "random", label: "shuffled" },
];

export const LIMITS = {
  title: 120,
  minMarks: 1,
  maxMarks: 400,
  minMinutes: 5,
  maxMinutes: 480,
  maxSeed: 2_147_483_647,
} as const;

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
    durationMinutes: z
      .number({ error: "enter the time in minutes." })
      .int({ error: "use whole minutes." })
      .min(LIMITS.minMinutes, { error: `at least ${LIMITS.minMinutes} minutes.` })
      .max(LIMITS.maxMinutes, { error: `at most ${LIMITS.maxMinutes} minutes.` }),
    targetMarks: z
      .number({ error: "enter the total marks." })
      .int({ error: "use a whole number of marks." })
      .min(LIMITS.minMarks, { error: "at least 1 mark." })
      .max(LIMITS.maxMarks, { error: `at most ${LIMITS.maxMarks} marks.` }),
    allowOverBy: z.number().int().min(0).max(50).default(0),
    mix: z.union([z.literal("any"), z.object({ easy: pct, medium: pct, hard: pct })]),
    types: z.array(uuid).max(20).default([]),
    include: z.array(uuid).max(500).default([]),
    exclude: z.array(uuid).max(500).default([]),
    years: z.array(z.number().int().min(1990).max(2100)).max(60).default([]),
    papers: z.array(z.string().trim().min(1).max(24)).max(60).default([]),
    avoidUsed: z.boolean().default(false),
    ordering: z.enum(["progressive", "by_topic", "by_type", "random"]).default("progressive"),
    seed: z.number().int().min(0).max(LIMITS.maxSeed).nullable().default(null),
    /** Keep a paper that came out short instead of adjusting. */
    accept: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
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

/** The engine request for a validated builder input. Whole questions only (`allowParts: false`). */
export function toEngineRequest(v: BuilderValues, syllabusVersionId: string, seed: number): GenerateRequestInput {
  const sources: NonNullable<GenerateRequestInput["sources"]> = {};
  if (v.years.length > 0) sources.years = [...new Set(v.years)].sort((a, b) => a - b);
  if (v.papers.length > 0) sources.paperNumbers = [...new Set(v.papers)].sort();
  return {
    syllabusVersionId,
    title: v.title,
    durationMinutes: v.durationMinutes,
    targetMarks: v.targetMarks,
    allowOverBy: v.allowOverBy,
    topics: { include: [...new Set(v.include)], exclude: [...new Set(v.exclude)] },
    questionTypes: [...new Set(v.types)],
    difficultyMix: v.mix,
    sources: Object.keys(sources).length > 0 ? sources : undefined,
    excludePreviouslyUsed: v.avoidUsed,
    allowParts: false,
    ordering: v.ordering,
    seed,
    lockedItems: [],
  };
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
