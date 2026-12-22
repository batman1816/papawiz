import { z } from "zod";
import { NOTE_MAX, REASON_KEYS } from "./reasons";

const id = z.guid("that id doesn't look right. refresh the page.");

/** What a person sends: one question (past-paper or their own AI-made one), what is wrong, and an optional note. */
export const reportSchema = z
  .object({
    questionId: id.nullable(),
    aiQuestionId: id.nullable(),
    reasons: z
      .array(z.enum(REASON_KEYS, { error: "pick what's wrong." }))
      .min(1, "pick at least one thing that's wrong.")
      .max(REASON_KEYS.length)
      .transform((r) => [...new Set(r)]),
    note: z.string().trim().max(NOTE_MAX, `keep the note under ${NOTE_MAX} characters.`).default(""),
    share: z.boolean().default(false),
  })
  .refine((d) => (d.questionId === null) !== (d.aiQuestionId === null), { message: "say which question this is about." })
  // sharing only means something for an AI-made question
  .transform((d) => ({ ...d, share: d.aiQuestionId !== null && d.share }));

export type ReportInput = z.input<typeof reportSchema>;

export const reportActionSchema = z.object({
  question_id: id.optional(),
  report_id: id.optional(),
  action: z.enum(["send_to_review", "dismiss", "resolved"], { error: "choose what to do." }),
}).refine((d) => (d.question_id === undefined) !== (d.report_id === undefined), { message: "say which reports." });

export const fixMarksSchema = z.object({
  question_id: id,
  resolve: z.boolean().default(false),
  parts: z
    .array(z.object({ id, marks: z.number({ error: "marks must be numbers." }).int("whole marks only.").min(0, "marks can't be negative.").max(100, "100 marks at most.") }))
    .min(1, "there's nothing to change.")
    .max(60),
});

/** `part:<id>` form fields (one number each) into the shape the database wants. */
export function partsFromForm(form: FormData): { id: string; marks: number }[] {
  const out: { id: string; marks: number }[] = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("part:") || typeof value !== "string" || value.trim() === "") continue;
    out.push({ id: key.slice(5), marks: Number(value) });
  }
  return out;
}
