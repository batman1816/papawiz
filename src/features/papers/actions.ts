"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadPoolRows, loadQuestionTypes, loadTree, mcqTypeIds } from "@/features/generator/data";
import { nodePathsFromTree, toCandidateUnits } from "@/features/generator/pool";
import {
  GenerateRequestSchema,
  ENGINE_VERSION,
  recalcTotals,
  regenerate,
  replaceItem,
  type CandidateUnit,
  type GenerateRequestInput,
  type GenerateResult,
  type PaperItem,
} from "@/services/exam-engine";
import { itemFromUnit } from "@/services/exam-engine/paper";
import { emptyRemovalCounts } from "@/services/exam-engine/pool";
import { mergeAiItems, slotKey, toSaveItems, type PaperSlot } from "@/features/aiq/merge";
import { loadPaperView, type PaperView } from "./view";

export type EditResponse = { ok: true; view: PaperView; message?: string } | { ok: false; message: string };

const id = z.guid();

const EditsSchema = z.object({
  title: z.string().trim().min(1, { error: "give your paper a name." }).max(120, { error: "keep the name under 120 characters." }),
  durationMinutes: z.number().int().min(5, { error: "at least 5 minutes." }).max(480, { error: "at most 480 minutes." }),
  /** Empty = the default instructions. */
  instructions: z.array(z.string().trim().max(300)).max(20),
  kind: z.enum(["exam", "worksheet"]).optional(),
  items: z
    .array(
      z
        .object({
          /** A past-paper question... */
          questionId: z.guid().nullable().optional(),
          /** ...or an AI-made one. Exactly one of the two. */
          aiQuestionId: z.guid().nullable().optional(),
          locked: z.boolean(),
          marksOverride: z.number().int().min(1, { error: "marks start at 1." }).max(100, { error: "marks can't go over 100." }).nullable().optional(),
        })
        .refine((i) => Boolean(i.questionId) !== Boolean(i.aiQuestionId), { error: "something is off with that question. reload the page." }),
    )
    .min(1, { error: "a paper needs at least one question." })
    .max(200),
});
export type PaperEdits = z.input<typeof EditsSchema>;

type Row = {
  id: string;
  title: string;
  syllabus_version_id: string;
  request: Record<string, unknown> | null;
  seed: number | null;
  target_marks: number | null;
  duration_minutes: number | null;
  generated_paper_items: Array<{ position: number; question_id: string | null; ai_question_id: string | null; locked: boolean; marks: number; marks_override: number | null }>;
};

/** The paper's items in order, past-paper and AI-made alike, with their lock and re-mark. */
function slotsOf(row: Row): PaperSlot[] {
  return row.generated_paper_items.map((i) => ({ questionId: i.question_id, aiQuestionId: i.ai_question_id, locked: i.locked, marksOverride: i.marks_override }));
}

/** Marks the AI-made questions bring (the engine only knows the past-paper ones). */
const aiMarksOf = (row: Row) => row.generated_paper_items.filter((i) => i.ai_question_id).reduce((a, i) => a + i.marks, 0);

async function loadRow(paperId: string, userId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("generated_papers")
    .select("id, title, syllabus_version_id, request, seed, target_marks, duration_minutes, generated_paper_items(position, question_id, ai_question_id, locked, marks, marks_override)")
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle<Row>();
  if (error) throw new Error(error.message);
  if (data) data.generated_paper_items.sort((a, b) => a.position - b.position);
  return { supabase, row: data };
}

function cleanInstructions(lines: string[]): string[] | null {
  const kept = lines.map((l) => l.trim()).filter(Boolean);
  return kept.length > 0 ? kept : null;
}

/** The stored engine request, brought up to date with the paper's own fields. */
function requestFor(row: Row, edits?: { title: string; durationMinutes: number }): GenerateRequestInput {
  const stored = GenerateRequestSchema.safeParse(row.request ?? {});
  const base: GenerateRequestInput = stored.success
    ? stored.data
    : { syllabusVersionId: row.syllabus_version_id, title: row.title, durationMinutes: row.duration_minutes ?? 60, targetMarks: row.target_marks ?? 40, difficultyMix: "any" };
  return {
    ...base,
    syllabusVersionId: row.syllabus_version_id,
    title: edits?.title ?? row.title,
    durationMinutes: edits?.durationMinutes ?? row.duration_minutes ?? base.durationMinutes,
    targetMarks: row.target_marks ?? base.targetMarks,
    allowParts: false,
    lockedItems: [],
  };
}

/** The teacher's own mark for a question, kept when the paper is rebuilt around it. */
function overrideOf(row: Row, questionId: string): number | null {
  return row.generated_paper_items.find((i) => i.question_id === questionId)?.marks_override ?? null;
}

function storedRequest(row: Row, request: GenerateRequestInput) {
  const builder = (row.request as { builder?: unknown } | null)?.builder;
  return builder ? { ...request, builder } : request;
}

/** Engine paper for the stored items; items missing from the pool are rebuilt from what we stored. */
function paperFromRow(row: Row, pool: CandidateUnit[], request: GenerateRequestInput, opts: { nodePaths: Record<string, string>; mcqTypeIds: string[] }): GenerateResult {
  const byId = new Map(pool.map((u) => [u.questionId, u]));
  const items: PaperItem[] = row.generated_paper_items
    .filter((i): i is typeof i & { question_id: string } => Boolean(i.question_id))
    .map((i, idx) => {
      const unit = byId.get(i.question_id);
      if (unit) return itemFromUnit(unit, idx + 1, i.locked);
      return {
        number: idx + 1,
        unitId: i.question_id,
        questionId: i.question_id,
        partIds: null,
        marks: i.marks,
        difficulty: "medium",
        typeId: null,
        topicIds: [],
        locked: i.locked,
        recentlyUsed: false,
        suggestedMinutes: 0,
      };
    });
  const { totals, summary } = recalcTotals(pool, request, items, opts);
  return {
    engineVersion: ENGINE_VERSION,
    seed: Number(row.seed ?? 1),
    ordering: (request.ordering ?? "progressive") as GenerateResult["ordering"],
    items,
    totals,
    summary,
    shortfall: [],
    stats: { pool: { input: pool.length, candidates: pool.length, questions: pool.length, removed: emptyRemovalCounts() }, cost: 0, restarts: 0 },
  };
}

async function engineContext(row: Row) {
  // The engine fills only the marks the AI-made questions don't already take (and never less than the past-paper ones have now).
  const stored = requestFor(row);
  const ai = aiMarksOf(row);
  const pastNow = row.generated_paper_items.filter((i) => i.question_id).reduce((a, i) => a + i.marks, 0);
  const request = ai > 0 ? { ...stored, targetMarks: Math.max(1, stored.targetMarks - ai, pastNow) } : stored;
  const sources = request.sources;
  const [rows, tree, types] = await Promise.all([
    loadPoolRows(row.syllabus_version_id, sources?.years ?? null, sources?.paperNumbers ?? null),
    loadTree(row.syllabus_version_id),
    loadQuestionTypes(),
  ]);
  const opts = { nodePaths: nodePathsFromTree(tree), mcqTypeIds: mcqTypeIds(types) };
  const pool = toCandidateUnits(rows);
  return { request, pool, opts, paper: paperFromRow(row, pool, request, opts) };
}

async function finish(paperId: string, userId: string, message?: string): Promise<EditResponse> {
  revalidatePath("/papers");
  const supabase = await createClient();
  const view = await loadPaperView(supabase, paperId, userId);
  if (!view) return { ok: false, message: "paper not found." };
  return { ok: true, view, message };
}

/** Save title, time, instructions and the (reordered, trimmed, locked) question list. */
export async function savePaperEdits(paperId: string, raw: PaperEdits): Promise<EditResponse> {
  const user = await getUser();
  if (!user) return { ok: false, message: "you're signed out. sign in again." };
  if (!id.safeParse(paperId).success) return { ok: false, message: "paper not found." };
  const parsed = EditsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "check your changes." };
  const edits = parsed.data;
  try {
    const { supabase, row } = await loadRow(paperId, user.id);
    if (!row) return { ok: false, message: "paper not found." };
    // Edits may only drop, reorder or (un)lock questions already in the paper.
    const current = new Set(slotsOf(row).map(slotKey));
    const slots: PaperSlot[] = edits.items.map((i) => ({ questionId: i.questionId ?? null, aiQuestionId: i.aiQuestionId ?? null, locked: i.locked, marksOverride: i.marksOverride ?? null }));
    const keys = slots.map(slotKey);
    if (new Set(keys).size !== keys.length || keys.some((k) => !current.has(k))) {
      return { ok: false, message: "this paper changed somewhere else. reload the page." };
    }
    const request = requestFor(row, edits);
    const { error } = await supabase.rpc("save_paper", {
      p_paper: paperId,
      p: {
        title: edits.title,
        duration_minutes: edits.durationMinutes,
        instructions: cleanInstructions(edits.instructions),
        request: storedRequest(row, request),
        ...(edits.kind ? { kind: edits.kind } : {}),
        items: toSaveItems(slots),
      },
    });
    if (error) return { ok: false, message: "couldn't save that. try again." };
    return await finish(paperId, user.id);
  } catch {
    return { ok: false, message: "couldn't reach the database. try again." };
  }
}

const ReplaceSchema = z.object({ questionId: z.guid(), avoid: z.array(z.guid()).max(200).default([]) });

/** Swap one question for a similar one (same filters, never over the target, never a duplicate). */
export async function replaceQuestion(paperId: string, raw: z.input<typeof ReplaceSchema>): Promise<EditResponse> {
  const user = await getUser();
  if (!user) return { ok: false, message: "you're signed out. sign in again." };
  if (!id.safeParse(paperId).success) return { ok: false, message: "paper not found." };
  const parsed = ReplaceSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "couldn't read that request." };
  try {
    const { supabase, row } = await loadRow(paperId, user.id);
    if (!row) return { ok: false, message: "paper not found." };
    const ctx = await engineContext(row);
    const target = ctx.paper.items.find((i) => i.questionId === parsed.data.questionId);
    if (!target) return { ok: false, message: "that question isn't in this paper anymore. reload the page." };
    const inPaper = new Set(ctx.paper.items.map((i) => i.questionId));
    const avoid = new Set(parsed.data.avoid);
    const pool = ctx.pool.filter((u) => inPaper.has(u.questionId) || !avoid.has(u.questionId));
    const { paper, replacement } = replaceItem(pool, ctx.request, ctx.paper, target.unitId, ctx.opts);
    if (!replacement) return { ok: false, message: "no other question fits there (same settings, without going over your total)." };
    // AI-made questions stay exactly where they are: the engine only knows the past-paper ones.
    const pastNow: PaperSlot[] = paper.items.map((i) => ({ questionId: i.questionId, aiQuestionId: null, locked: i.locked, marksOverride: overrideOf(row, i.questionId) }));
    const { error } = await supabase.rpc("save_paper", {
      p_paper: paperId,
      p: { items: toSaveItems(mergeAiItems(slotsOf(row), pastNow)) },
    });
    if (error) return { ok: false, message: "couldn't save that. try again." };
    return await finish(paperId, user.id, `swapped question ${target.number}.`);
  } catch {
    return { ok: false, message: "couldn't reach the question bank. try again." };
  }
}

/** New seed for everything that isn't locked. */
export async function rerollUnlocked(paperId: string): Promise<EditResponse> {
  const user = await getUser();
  if (!user) return { ok: false, message: "you're signed out. sign in again." };
  if (!id.safeParse(paperId).success) return { ok: false, message: "paper not found." };
  try {
    const { supabase, row } = await loadRow(paperId, user.id);
    if (!row) return { ok: false, message: "paper not found." };
    const aiCount = row.generated_paper_items.filter((i) => i.ai_question_id).length;
    if (row.generated_paper_items.length === aiCount) return { ok: false, message: "this paper only has AI-made questions, and rerolling never touches those. add or remove questions by hand." };
    const ctx = await engineContext(row);
    const result = regenerate(ctx.pool, ctx.request, ctx.paper, ctx.opts);
    if (result.items.length === 0) return { ok: false, message: "the bank couldn't make a fresh set with these settings." };
    // AI-made questions are always kept, in their places; the engine's questions fill the rest.
    const pastNow: PaperSlot[] = result.items.map((i) => ({ questionId: i.questionId, aiQuestionId: null, locked: i.locked, marksOverride: i.locked ? overrideOf(row, i.questionId) : null }));
    const { error } = await supabase.rpc("save_paper", {
      p_paper: paperId,
      p: {
        seed: result.seed,
        request: storedRequest(row, { ...requestFor(row), seed: result.seed }),
        shortfall: result.shortfall.length > 0 ? result.shortfall : null,
        items: toSaveItems(mergeAiItems(slotsOf(row), pastNow)),
      },
    });
    if (error) return { ok: false, message: "couldn't save that. try again." };
    const locked = result.items.filter((i) => i.locked).length;
    const aiNote = aiCount > 0 ? ` your ${aiCount} AI-made question${aiCount === 1 ? "" : "s"} stayed put.` : "";
    return await finish(paperId, user.id, (locked > 0 ? `rerolled. kept your ${locked} locked.` : "rerolled the whole paper.") + aiNote);
  } catch {
    return { ok: false, message: "couldn't reach the question bank. try again." };
  }
}

const AddAiSchema = z.object({ aiQuestionId: z.guid(), replaceQuestionId: z.guid().nullish() });

/**
 * Puts one of the caller's AI-made questions into a paper: at the end, or in place of a past-paper question
 * (`replaceQuestionId`). Everything else in the paper, AI-made questions included, is passed through unchanged.
 */
export async function addAiQuestionToPaper(paperId: string, raw: z.input<typeof AddAiSchema>): Promise<EditResponse> {
  const user = await getUser();
  if (!user) return { ok: false, message: "you're signed out. sign in again." };
  if (!id.safeParse(paperId).success) return { ok: false, message: "paper not found." };
  const parsed = AddAiSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "couldn't read that request." };
  const { aiQuestionId, replaceQuestionId } = parsed.data;
  try {
    const { supabase, row } = await loadRow(paperId, user.id);
    if (!row) return { ok: false, message: "paper not found." };
    const { data: mine } = await supabase.from("ai_generated_questions").select("id").eq("id", aiQuestionId).eq("user_id", user.id).maybeSingle();
    if (!mine) return { ok: false, message: "that AI question isn't there anymore." };
    const slots = slotsOf(row);
    if (slots.some((s) => s.aiQuestionId === aiQuestionId)) return { ok: false, message: "that question is already in this paper." };
    if (slots.length >= 200) return { ok: false, message: "a paper can have up to 200 questions." };
    const added: PaperSlot = { questionId: null, aiQuestionId, locked: false, marksOverride: null };
    let next: PaperSlot[];
    if (replaceQuestionId) {
      const at = slots.findIndex((s) => s.questionId === replaceQuestionId);
      if (at < 0) return { ok: false, message: "that question isn't in this paper anymore. reload the page." };
      next = slots.map((s, i) => (i === at ? added : s));
    } else next = [...slots, added];
    const { error } = await supabase.rpc("save_paper", { p_paper: paperId, p: { items: toSaveItems(next) } });
    if (error) return { ok: false, message: "couldn't save that. try again." };
    return await finish(paperId, user.id, replaceQuestionId ? "swapped in the AI-made question." : "added the AI-made question at the end.");
  } catch {
    return { ok: false, message: "couldn't reach the database. try again." };
  }
}

export async function deletePaper(paperId: string): Promise<{ ok: boolean; message?: string }> {
  const user = await getUser();
  if (!user) return { ok: false, message: "you're signed out. sign in again." };
  if (!id.safeParse(paperId).success) return { ok: false, message: "paper not found." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("generated_papers").delete({ count: "exact" }).eq("id", paperId).eq("user_id", user.id);
  if (error) return { ok: false, message: "couldn't delete it. try again." };
  if (!count) return { ok: false, message: "paper not found." };
  revalidatePath("/papers");
  return { ok: true };
}

/** Copy a paper (same questions and settings) and open the copy. */
export async function duplicatePaper(paperId: string): Promise<{ ok: false; message: string }> {
  const user = await getUser();
  if (!user) return { ok: false, message: "you're signed out. sign in again." };
  if (!id.safeParse(paperId).success) return { ok: false, message: "paper not found." };
  let newId: string;
  try {
    const supabase = await createClient();
    const { data: row, error } = await supabase
      .from("generated_papers")
      .select("title, syllabus_version_id, request, seed, engine_version, target_marks, duration_minutes, instructions, shortfall, kind, generated_paper_items(position, question_id, ai_question_id, locked, marks_override)")
      .eq("id", paperId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error || !row) return { ok: false, message: "paper not found." };
    const items = [...(row.generated_paper_items as Array<{ position: number; question_id: string | null; ai_question_id: string | null; locked: boolean; marks_override: number | null }>)]
      .sort((a, b) => a.position - b.position)
      .filter((i) => i.question_id || i.ai_question_id);
    const title = `${String(row.title).slice(0, 112)} (copy)`;
    const { data, error: saveError } = await supabase.rpc("save_paper", {
      p_paper: null,
      p: {
        title,
        syllabus_version_id: row.syllabus_version_id,
        request: row.request,
        seed: row.seed,
        engine_version: row.engine_version,
        target_marks: row.target_marks,
        duration_minutes: row.duration_minutes,
        instructions: row.instructions,
        shortfall: row.shortfall,
        kind: row.kind,
        items: toSaveItems(items.map((i) => ({ questionId: i.question_id, aiQuestionId: i.ai_question_id, locked: i.locked, marksOverride: i.marks_override }))),
      },
    });
    if (saveError || typeof data !== "string") return { ok: false, message: "couldn't copy it. try again." };
    newId = data;
  } catch {
    return { ok: false, message: "couldn't reach the database. try again." };
  }
  revalidatePath("/papers");
  redirect(`/papers/${newId}`);
}
