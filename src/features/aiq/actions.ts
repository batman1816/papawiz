"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { aiEnvStatus, getProvider } from "@/services/ai";
import { OptionsSchema } from "@/services/ai/question";
import { cleanBasedOn, remakeQuestions, MSG, type AiqDeps } from "./engine";
import { loadMyQuestions } from "./data";
import { toSaveItems, type PaperSlot } from "./merge";
import { supabaseAiqStore } from "./store";
import type { AiqQuestion, RemakeOutcome, SimpleResult } from "./types";

const guid = z.guid();
const SIGNED_OUT = "your session ran out. sign in again, then retry.";

const RemakeSchema = z.object({ sourceId: guid, options: OptionsSchema, basedOn: z.string().max(200).nullish() });
export type RemakeRequest = z.input<typeof RemakeSchema>;

/**
 * Remakes one past-paper question into 1 to 3 new ones (premium). Writes, checks the answers with a second model,
 * saves, and returns the saved questions for a preview. Figure questions are refused before any credit is used; a
 * failed run gives the credits back. Takes up to ~4 minutes: the pages that call it set maxDuration.
 */
export async function remakeAction(raw: RemakeRequest): Promise<RemakeOutcome> {
  const user = await getUser();
  if (!user) return { state: "error", message: SIGNED_OUT, questions: [], creditsLeft: null };
  const parsed = RemakeSchema.safeParse(raw);
  if (!parsed.success) return { state: "refused", message: `check the options: ${parsed.error.issues[0]?.message ?? "something is off"}.`, questions: [], creditsLeft: null };
  if (!aiEnvStatus().keySet) return { state: "not_configured", message: MSG.not_configured, questions: [], creditsLeft: null };
  const supabase = await createClient();
  const deps: AiqDeps = { store: supabaseAiqStore(supabase), getProvider: (model) => getProvider({ model }) };
  const out = await remakeQuestions(deps, { sourceId: parsed.data.sourceId, options: parsed.data.options, basedOn: cleanBasedOn(parsed.data.basedOn) });
  if (out.state === "done") revalidatePath("/ai-questions");
  return out;
}

// ---------------------------------------------------------------------------------------------
// Edit and delete

const EditSchema = z.object({
  id: guid,
  stem: z.string().trim().max(6000),
  parts: z.array(z.object({ label: z.string().trim().min(1).max(12), text: z.string().trim().min(1, { error: "every part needs some text." }).max(2000), marks: z.number().int().min(1, { error: "marks start at 1." }).max(60) })).max(12),
  /** Used when there are no parts. */
  totalMarks: z.number().int().min(1, { error: "marks start at 1." }).max(60),
  answers: z.array(z.object({ part: z.string().trim().max(12).nullable(), text: z.string().trim().max(2000) })).max(24),
  markScheme: z.array(z.object({ part: z.string().trim().max(12).nullable(), text: z.string().trim().max(2000), marks: z.number().int().min(0).max(60) })).max(40),
  basedOn: z.string().max(200).nullish(),
});
export type EditRequest = z.input<typeof EditSchema>;

/** The owner changes an AI question. It is then "not checked" and its worked solution is dropped (the database does that). */
export async function editAiQuestionAction(raw: EditRequest): Promise<SimpleResult & { question?: AiqQuestion }> {
  const user = await getUser();
  if (!user) return { ok: false, message: SIGNED_OUT };
  const parsed = EditSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "check your changes." };
  const e = parsed.data;
  if (!e.stem && e.parts.length === 0) return { ok: false, message: "write the question first." };
  const total = e.parts.length > 0 ? e.parts.reduce((a, p) => a + p.marks, 0) : e.totalMarks;
  if (total > 60) return { ok: false, message: "a question can be worth at most 60 marks." };
  const answers = e.answers.filter((a) => a.text);
  const scheme = e.markScheme.filter((m) => m.text);
  const basedOn = cleanBasedOn(e.basedOn);
  const content = { v: 1, stem: e.stem, parts: e.parts.map((p) => ({ label: p.label, text: p.text, marks: p.marks })), ...(basedOn ? { based_on: basedOn } : {}) };
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("ai_edit_question", {
      p_id: e.id,
      p_content: content,
      p_total_marks: total,
      p_answers: answers.length > 0 ? { v: 1, entries: answers } : null,
      p_mark_scheme: scheme.length > 0 ? { v: 1, entries: scheme } : null,
    });
    if (error) {
      if (error.code === "P0002") return { ok: false, message: "that question isn't yours or was deleted. reload the page." };
      if (error.code === "22023") return { ok: false, message: "that question isn't in the right shape: marks must add up to between 1 and 60, and every part needs text and marks." };
      if (error.code === "42501") return { ok: false, message: SIGNED_OUT };
      return { ok: false, message: "couldn't save that. try again." };
    }
  } catch {
    return { ok: false, message: "couldn't reach the database. try again." };
  }
  revalidatePath("/ai-questions");
  return {
    ok: true,
    message: "saved. it's marked 'not checked' now, because you changed it.",
    question: {
      id: e.id,
      stem: e.stem,
      parts: e.parts,
      totalMarks: total,
      answers,
      markScheme: scheme,
      solution: null,
      validation: "unverifiable",
      validationNote: "edited by hand.",
      difficulty: "same",
      basedOn,
    },
  };
}

/** Deletes an AI question. The database refuses while a paper still uses it: we say which. */
export async function deleteAiQuestionAction(id: string): Promise<SimpleResult> {
  const user = await getUser();
  if (!user) return { ok: false, message: SIGNED_OUT };
  if (!guid.safeParse(id).success) return { ok: false, message: "that question isn't there anymore." };
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("ai_delete_question", { p_id: id });
    if (error) {
      if (error.code === "23503") {
        const used = (await loadMyQuestions(supabase).catch(() => [])).find((q) => q.id === id)?.inPapers ?? [];
        const names = used.slice(0, 3).map((p) => `"${p.title}"`).join(", ");
        return { ok: false, message: `this question is in ${names || "one of your papers"}. take it out of the paper first (open the paper, then ✕ remove), then delete it here.` };
      }
      if (error.code === "P0002") return { ok: false, message: "that question isn't there anymore. reload the page." };
      return { ok: false, message: "couldn't delete it. try again." };
    }
  } catch {
    return { ok: false, message: "couldn't reach the database. try again." };
  }
  revalidatePath("/ai-questions");
  return { ok: true, message: "deleted." };
}

// ---------------------------------------------------------------------------------------------
// A worksheet from ticked questions

const WorksheetSchema = z.object({
  ids: z.array(guid).min(1, { error: "tick at least one question." }).max(40, { error: "a worksheet can have up to 40 questions." }),
  title: z.string().trim().min(1, { error: "give the worksheet a name." }).max(120, { error: "keep the name under 120 characters." }),
});

/** Makes a new worksheet (a paper of kind worksheet) from the user's own AI questions, in the order given, then opens it. */
export async function makeWorksheetAction(raw: z.input<typeof WorksheetSchema>): Promise<SimpleResult> {
  const user = await getUser();
  if (!user) return { ok: false, message: SIGNED_OUT };
  const parsed = WorksheetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "check the form." };
  const { ids, title } = parsed.data;
  if (new Set(ids).size !== ids.length) return { ok: false, message: "a question can only be on a worksheet once." };

  let paperId: string;
  try {
    const supabase = await createClient();
    const mine = await loadMyQuestions(supabase);
    const picked = ids.map((id) => mine.find((q) => q.id === id));
    if (picked.some((q) => !q)) return { ok: false, message: "one of those questions isn't there anymore. reload the page." };
    const list = picked as NonNullable<(typeof picked)[number]>[];
    const version = list.find((q) => q.syllabusVersionId)?.syllabusVersionId;
    if (!version) return { ok: false, message: "these questions don't know their syllabus (the past-paper question they came from was removed), so a worksheet can't be made from them." };
    const slots: PaperSlot[] = list.map((q) => ({ questionId: null, aiQuestionId: q.id, locked: false, marksOverride: null }));
    const total = list.reduce((a, q) => a + q.totalMarks, 0);
    const { data, error } = await supabase.rpc("save_paper", {
      p_paper: null,
      p: {
        title,
        syllabus_version_id: version,
        request: {},
        kind: "worksheet",
        target_marks: total > 0 ? total : null,
        instructions: null,
        items: toSaveItems(slots),
      },
    });
    if (error || typeof data !== "string") {
      if (error?.code === "53400") return { ok: false, message: "you've reached your saved paper limit. delete an old paper first." };
      if (error?.code === "42501") return { ok: false, message: SIGNED_OUT };
      return { ok: false, message: "couldn't make the worksheet. try again." };
    }
    paperId = data;
  } catch {
    return { ok: false, message: "couldn't reach the database. try again." };
  }
  revalidatePath("/papers");
  redirect(`/papers/${paperId}?new=1`);
}
