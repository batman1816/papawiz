import { z } from "zod";

const EPS = 1e-6;
const percent = z.number().min(0).max(100);
const id = z.string().min(1);
const optionalIds = z.array(id).optional();

const bounds = z
  .object({ min: z.number().int().min(0).optional(), max: z.number().int().positive().optional() })
  .optional();

/** Generator request (docs/exam-engine.md §2). Percentages are of marks and sum to 100. */
export const GenerateRequestSchema = z
  .object({
    syllabusVersionId: id,
    title: z.string().trim().min(1).max(200),
    durationMinutes: z.number().int().positive().max(24 * 60),
    targetMarks: z.number().int().positive().max(2000),
    /** Extra marks above targetMarks the user explicitly accepted. Default 0. */
    allowOverBy: z.number().int().min(0).max(200).default(0),
    topics: z
      .object({ include: z.array(id).default([]), exclude: z.array(id).default([]) })
      .default({ include: [], exclude: [] }),
    topicWeights: z.record(id, z.number().min(0)).optional(),
    questionTypes: z.array(id).default([]),
    typeMix: z.record(id, percent).optional(),
    difficultyMix: z.union([
      z.literal("any"),
      z.object({ easy: percent, medium: percent, hard: percent }),
    ]),
    questionCount: bounds,
    marksPerQuestion: bounds,
    sources: z
      .object({
        years: z.array(z.number().int()).optional(),
        sessionIds: optionalIds,
        paperNumbers: optionalIds,
        variants: optionalIds,
      })
      .optional(),
    excludePreviouslyUsed: z.boolean().default(false),
    allowParts: z.boolean().default(false),
    ordering: z.enum(["progressive", "by_topic", "by_type", "random"]).default("progressive"),
    seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    lockedItems: z.array(id).default([]),
  })
  .superRefine((r, ctx) => {
    if (r.difficultyMix !== "any") {
      const { easy, medium, hard } = r.difficultyMix;
      if (Math.abs(easy + medium + hard - 100) > EPS) {
        ctx.addIssue({ code: "custom", path: ["difficultyMix"], message: "Difficulty percentages must sum to 100." });
      }
    }
    if (r.typeMix) {
      const values = Object.values(r.typeMix);
      const sum = values.reduce((a, b) => a + b, 0);
      if (values.length === 0 || Math.abs(sum - 100) > EPS) {
        ctx.addIssue({ code: "custom", path: ["typeMix"], message: "Type percentages must sum to 100." });
      }
      if (r.questionTypes.length > 0) {
        for (const key of Object.keys(r.typeMix)) {
          if (!r.questionTypes.includes(key)) {
            ctx.addIssue({ code: "custom", path: ["typeMix", key], message: "Type is not among the chosen question types." });
          }
        }
      }
    }
    if (r.topicWeights) {
      const values = Object.values(r.topicWeights);
      if (values.length === 0 || values.reduce((a, b) => a + b, 0) <= 0) {
        ctx.addIssue({ code: "custom", path: ["topicWeights"], message: "Topic weights must have a positive sum." });
      }
      if (r.topics.include.length > 0) {
        for (const key of Object.keys(r.topicWeights)) {
          if (!r.topics.include.includes(key)) {
            ctx.addIssue({ code: "custom", path: ["topicWeights", key], message: "Weighted topic is not an included topic." });
          }
        }
      }
    }
    const overlap = r.topics.include.filter((t) => r.topics.exclude.includes(t));
    if (overlap.length > 0) {
      ctx.addIssue({ code: "custom", path: ["topics"], message: "A topic cannot be both included and excluded." });
    }
    for (const key of ["questionCount", "marksPerQuestion"] as const) {
      const b = r[key];
      if (b && b.min !== undefined && b.max !== undefined && b.min > b.max) {
        ctx.addIssue({ code: "custom", path: [key], message: "min must not exceed max." });
      }
    }
  });

export type GenerateRequestInput = z.input<typeof GenerateRequestSchema>;
export type GenerateRequest = z.output<typeof GenerateRequestSchema>;

export class EngineRequestError extends Error {
  readonly issues: z.core.$ZodIssue[];
  constructor(issues: z.core.$ZodIssue[]) {
    super(`Invalid generate request: ${issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
    this.name = "EngineRequestError";
    this.issues = issues;
  }
}

/** Parse and validate a request; throws EngineRequestError on invalid input. */
export function parseRequest(input: unknown): GenerateRequest {
  const parsed = GenerateRequestSchema.safeParse(input);
  if (!parsed.success) throw new EngineRequestError(parsed.error.issues);
  return parsed.data;
}
