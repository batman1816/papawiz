"use server";

import { z } from "zod";
import { getUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getProvider } from "@/services/ai";
import { correctMark, parseResult } from "@/services/ai/marking";
import { markStep, markingStatus, progressFromError, startMarking, MSG, type MarkingDeps } from "./engine";
import { supabaseMarkingStore, StoreError } from "./store";
import type { MarkingProgress } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SIGNED_OUT: MarkingProgress = {
  state: "error",
  message: MSG.signed_out,
  phase: "idle",
  readDone: 0,
  readTotal: 0,
  markDone: 0,
  markTotal: 0,
  canRetry: false,
};

/** Signed in and a valid id; premium, credits and who owns the check are enforced by the database. */
async function setup(id: string) {
  const user = await getUser();
  if (!user) return { ok: false as const, progress: SIGNED_OUT };
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false as const, progress: progressFromError({ code: "P0002", message: "not found" }) };
  const supabase = await createClient();
  const deps: MarkingDeps = { store: supabaseMarkingStore(supabase, user.id), getProvider: (model) => getProvider({ model }) };
  return { ok: true as const, deps, user, supabase };
}

// ---------------------------------------------------------------------------------------------
// Making a check

const createSchema = z.object({
  paper: z.object({ kind: z.enum(["generated", "exam"]), id: z.string().regex(UUID, "pick a paper") }),
  label: z.string().trim().min(1, "give it a short label, like mock 1").max(120, "keep the label under 120 characters"),
  pageCount: z.number().int().min(1, "add at least one page").max(12, "12 pages at most"),
  consent: z.literal(true, { error: "tick the box to say you're ok with this" }),
  consentBy: z.enum(["adult_student", "guardian_or_teacher"], { error: "say who is ticking the box" }),
});

export type CreateResult = { ok: true; id: string; userId: string } | { ok: false; error: string; field?: string };

/** Step one of every check: the row, with the consent. The photos are uploaded straight to storage afterwards, into <user>/<id>/<page>. */
export async function createSubmissionAction(input: unknown): Promise<CreateResult> {
  const user = await getUser();
  if (!user) return { ok: false, error: MSG.signed_out };
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message ?? "something in the form is off", field: String(issue?.path[0] ?? "") };
  }
  const { paper, label, pageCount, consentBy } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("marking_submissions")
    .insert({
      user_id: user.id,
      label,
      page_count: pageCount,
      consent_by: consentBy,
      generated_paper_id: paper.kind === "generated" ? paper.id : null,
      exam_paper_id: paper.kind === "exam" ? paper.id : null,
    })
    .select("id")
    .single();
  if (error || !data) {
    if (error?.code === "53400") return { ok: false, error: "you can check 10 papers a day. try again tomorrow." };
    if (error?.code === "42501") return { ok: false, error: MSG.not_premium };
    if (error?.code === "PGRST301") return { ok: false, error: MSG.signed_out };
    return { ok: false, error: MSG.generic };
  }
  return { ok: true, id: String(data.id), userId: user.id };
}

export type PastPaper = { id: string; year: number; series: string; paper: string | null; variant: string | null; title: string | null; questions: number; marks: number };

const pastPaperSchema = z.array(
  z.object({
    id: z.string(),
    year: z.number(),
    series: z.string().nullable(),
    paper_number: z.string().nullable(),
    variant: z.string().nullable(),
    title: z.string().nullable(),
    questions: z.number(),
    marks: z.number(),
  }),
);

/** Past papers of one syllabus that have marked questions. */
export async function listPastPapersAction(versionId: string): Promise<{ ok: true; papers: PastPaper[] } | { ok: false; error: string }> {
  const user = await getUser();
  if (!user) return { ok: false, error: MSG.signed_out };
  if (typeof versionId !== "string" || !UUID.test(versionId)) return { ok: false, error: "pick a subject first" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("marking_papers", { p_version: versionId });
  if (error) return { ok: false, error: MSG.generic };
  const parsed = pastPaperSchema.safeParse(data ?? []);
  if (!parsed.success) return { ok: false, error: MSG.generic };
  return {
    ok: true,
    papers: parsed.data.map((p) => ({ id: p.id, year: p.year, series: p.series ?? "", paper: p.paper_number, variant: p.variant, title: p.title, questions: p.questions, marks: p.marks })),
  };
}

// ---------------------------------------------------------------------------------------------
// Marking, one step per call. The pages that call these export maxDuration = 300.

export async function markingStatusAction(id: string): Promise<MarkingProgress> {
  const s = await setup(id);
  return s.ok ? markingStatus(s.deps, id) : s.progress;
}

/** Opens the 'grade' request (3 credits, given back if marking fails) and moves the check to 'marking'. */
export async function startMarkingAction(id: string): Promise<MarkingProgress> {
  const s = await setup(id);
  return s.ok ? startMarking(s.deps, id) : s.progress;
}

/** One step: read up to 4 photos, or mark up to 8 questions, or finish. Call again while the state is 'working'. */
export async function markStepAction(id: string): Promise<MarkingProgress> {
  const s = await setup(id);
  return s.ok ? markStep(s.deps, id) : s.progress;
}

// ---------------------------------------------------------------------------------------------
// After marking

export type CorrectResult = { ok: true; awarded: number; total: number } | { ok: false; error: string };

/** A person's correction of one part's mark. The AI's mark stays visible; the totals are worked out again. */
export async function correctMarkAction(id: string, key: string, partIndex: number, value: number): Promise<CorrectResult> {
  const s = await setup(id);
  if (!s.ok) return { ok: false, error: s.progress.message };
  if (typeof key !== "string" || typeof value !== "number" || !Number.isInteger(partIndex) || !Number.isFinite(value)) {
    return { ok: false, error: "that mark doesn't look right" };
  }
  try {
    const sub = await s.deps.store.get(id);
    if (sub.status !== "done") return { ok: false, error: "this check isn't finished yet" };
    const result = parseResult(sub.result);
    if (!result) return { ok: false, error: "couldn't read the saved result" };
    const next = correctMark(result, key, partIndex, value);
    if (!next) return { ok: false, error: "couldn't find that question" };
    await s.deps.store.saveResult(id, { result: next, awarded: next.awarded, total: next.total }, true);
    return { ok: true, awarded: next.awarded, total: next.total };
  } catch (e) {
    return { ok: false, error: progressFromError(e).message };
  }
}

/** Removes the photos (if any are left) and the whole row, result included. */
export async function deleteSubmissionAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await setup(id);
  if (!s.ok) return { ok: false, error: s.progress.message };
  try {
    // Deleting a check that is still being marked: close its request as failed so the credits come back.
    const sub = await s.deps.store.get(id).catch(() => null);
    if (sub?.status === "marking" && sub.requestId) {
      await s.deps.store
        .finishRequest({ requestId: sub.requestId, ok: false, provider: "none", model: "none", inputTokens: 0, outputTokens: 0, latencyMs: 0, error: "deleted by the user" })
        .catch(() => undefined);
    }
    await s.deps.store.deleteAll(id);
    return { ok: true };
  } catch (e) {
    if (e instanceof StoreError && e.code === "storage") {
      return { ok: false, error: "couldn't remove your photos just now, so nothing was deleted. try again. they're deleted on their own within 7 days anyway." };
    }
    return { ok: false, error: progressFromError(e).message };
  }
}
