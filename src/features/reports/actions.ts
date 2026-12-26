"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/lib/action-state";
import { getAccount, getUser, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { reportErrorText } from "./errors";
import { fixMarksSchema, partsFromForm, reportActionSchema, reportSchema, type ReportInput } from "./schemas";

export type ReportResult = { ok: true; already?: boolean } | { ok: false; message: string };

/** A person reports a problem with one question. The database enforces one open report each and 40 a day. */
export async function reportQuestionAction(input: ReportInput): Promise<ReportResult> {
  const user = await getUser();
  if (!user) return { ok: false, message: "sign in to report a problem." };
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "check the report and try again." };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("report_question", {
    p_question: d.questionId,
    p_ai_question: d.aiQuestionId,
    p_reasons: d.reasons,
    p_note: d.note || null,
    p_share: d.share,
  });
  if (error?.code === "23505") return { ok: true, already: true };
  if (error) return { ok: false, message: reportErrorText(error, "couldn't send that. try again in a minute.") };
  return { ok: true };
}

async function staffGuard() {
  const user = await getUser();
  if (!user) return { ok: false as const, state: { error: "your session ran out. sign in again, then retry." } satisfies ActionState };
  const account = await getAccount();
  if (!account || !isStaff(account)) return { ok: false as const, state: { error: "that's for the papawiz team only." } satisfies ActionState };
  if (!isStaff(account, ["reviewer", "content_editor", "admin"])) {
    return { ok: false as const, state: { error: "only reviewers and content editors can change reports." } satisfies ActionState };
  }
  return { ok: true as const, supabase: await createClient() };
}

const DONE: Record<string, string> = {
  send_to_review: "sent to the review queue ✅ its reports are closed.",
  dismiss: "dismissed.",
  resolved: "marked resolved ✅",
};

/** One click on a report group: send to review, dismiss or resolved. */
export async function resolveReportsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = reportActionSchema.safeParse({
    question_id: form.get("question_id") || undefined,
    report_id: form.get("report_id") || undefined,
    action: form.get("action"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "check the form and try again." };
  const { error } = await g.supabase.rpc("reports_resolve", {
    p_question: parsed.data.question_id ?? null,
    p_report: parsed.data.report_id ?? null,
    p_action: parsed.data.action,
  });
  if (error) return { error: reportErrorText(error, "couldn't save that. try again.") };
  revalidatePath("/admin/reports");
  revalidatePath("/admin/review");
  return { message: DONE[parsed.data.action] };
}

/** Closes the reports about one PDF. */
export async function resolvePaperReportsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = z.object({ ids: z.array(z.string().uuid()).min(1).max(200), action: z.enum(["fixed", "dismissed"]) }).safeParse({ ids: form.getAll("id"), action: form.get("action") });
  if (!parsed.success) return { error: "check the form and try again." };
  const { error } = await g.supabase.rpc("paper_reports_resolve", { p_ids: parsed.data.ids, p_action: parsed.data.action });
  if (error) return { error: reportErrorText(error, "couldn't save that. try again.") };
  revalidatePath("/admin/reports");
  return { message: parsed.data.action === "fixed" ? "marked as fixed." : "dismissed." };
}

/** Fix a question's marks (part by part). The audit log records the before and after. */
export async function fixMarksAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = fixMarksSchema.safeParse({
    question_id: form.get("question_id"),
    resolve: form.get("resolve") === "yes",
    parts: partsFromForm(form),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "check the marks and try again." };
  const { data, error } = await g.supabase.rpc("question_fix_marks", {
    p_question: parsed.data.question_id,
    p_parts: parsed.data.parts,
    p_resolve: parsed.data.resolve,
  });
  if (error) return { error: reportErrorText(error, "couldn't change the marks. try again.") };
  revalidatePath("/admin/reports");
  revalidatePath("/admin/review");
  const total = (data as { total?: number } | null)?.total;
  return { message: `marks fixed ✅${typeof total === "number" ? ` the question is worth ${total} now.` : ""}${parsed.data.resolve ? " its reports are closed." : ""}` };
}
