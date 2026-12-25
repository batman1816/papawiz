"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";
import { EngineRequestError, generatePaper } from "@/services/exam-engine";
import { findSyllabus, loadPoolRows, loadQuestionTypes, requireTree, mcqTypeIds } from "./data";
import { available, filterLite, filtersFrom, toLitePool, toLitePoolWithRows, yearsNewestFirst, type LitePool } from "./estimate";
import { nodePathsFromTree, toCandidateUnits, type EnginePoolRow } from "./pool";
import {
  BuilderInputSchema,
  LIMITS,
  PickedInputSchema,
  effectiveFilters,
  engineTargetMarks,
  fieldErrors,
  isShortResult,
  sessionLabel,
  suggestedMinutes,
  toEngineRequest,
  type BuilderInput,
  type PickedInput,
} from "./request";
import { explainAll, fixesFrom, type Fix, type PlainShortfall } from "./shortfall";
import { buildTreeIndex } from "./tree";

const UNREACHABLE = "couldn't reach the question bank. try again in a moment.";

export type BuildResponse =
  | { status: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { status: "error"; message: string }
  | {
      status: "short";
      seed: number;
      totalMarks: number;
      targetMarks: number;
      /** Set for a "how many questions" build: how many were asked for. */
      askedQuestions: number | null;
      questionCount: number;
      problems: PlainShortfall[];
      fixes: Fix[];
      /** False when there is nothing to keep (no questions at all). */
      canKeep: boolean;
    };

type SaveArgs = {
  title: string;
  versionId: string;
  request: Record<string, unknown>;
  seed: number;
  engineVersion: string;
  kind: "exam" | "worksheet";
  targetMarks: number | null;
  durationMinutes: number | null;
  shortfall: unknown[] | null;
  items: Array<{ question_id: string; locked: boolean }>;
};

/** Saves a paper through the `save_paper` rpc. Returns its id, or null if it couldn't be saved. */
async function savePaper(a: SaveArgs): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_paper", {
    p_paper: null,
    p: {
      title: a.title,
      syllabus_version_id: a.versionId,
      request: a.request,
      seed: a.seed,
      engine_version: a.engineVersion,
      kind: a.kind,
      target_marks: a.targetMarks,
      duration_minutes: a.durationMinutes,
      instructions: null,
      shortfall: a.shortfall && a.shortfall.length > 0 ? a.shortfall : null,
      items: a.items,
    },
  });
  return error || typeof data !== "string" ? null : data;
}

/** Pool rows narrowed to the sessions the user picked (May/Jun ...). The database filters years and papers. */
function onlySessions(rows: readonly EnginePoolRow[], sessions: readonly string[]): EnginePoolRow[] {
  if (sessions.length === 0) return [...rows];
  const want = new Set(sessions);
  return rows.filter((r) => {
    const label = sessionLabel(r.series);
    return label !== null && want.has(label);
  });
}

/**
 * Builds a paper with the exam engine and saves it. Redirects to the new paper when it fits
 * (or the user chose to keep a short one); otherwise explains what the bank is missing.
 */
export async function buildPaperAction(raw: BuilderInput): Promise<BuildResponse> {
  const user = await getUser();
  if (!user) return { status: "error", message: "you're signed out. sign in again and retry." };

  const parsed = BuilderInputSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    return { status: "invalid", message: Object.values(errors)[0] ?? "check the highlighted fields.", fieldErrors: errors };
  }
  const input = parsed.data;

  const catalog = await getCatalog();
  if (catalog.length === 0) return { status: "error", message: UNREACHABLE };
  const pick = findSyllabus(catalog, input.syllabusId);
  if (!pick) return { status: "error", message: "we couldn't find that syllabus. pick it again." };
  const versionId = pick.syllabus.version_id;

  let paperId: string | null;
  try {
    const [allRows, tree, types] = await Promise.all([loadPoolRows(versionId, input.years, input.papers), requireTree(versionId), loadQuestionTypes()]);

    // topics must be this syllabus's own
    const known = new Set(tree.map((n) => n.id));
    if ([...input.include, ...input.exclude].some((id) => !known.has(id))) {
      return { status: "invalid", message: "one of those topics isn't in this syllabus. pick the topics again.", fieldErrors: { include: "one of those topics isn't in this syllabus." } };
    }

    const rows = onlySessions(allRows, input.sessions);
    const pool = toCandidateUnits(rows);
    const seed = input.seed ?? randomInt(0, LIMITS.maxSeed);

    // facts the request needs about the pool: the average question size, and the newest years
    const index = buildTreeIndex(tree);
    const lite = toLitePool(rows, index.indexOf, types.map((t) => t.id));
    const matching = available(
      filterLite(
        lite,
        filtersFrom(lite, index, { include: input.include, exclude: input.exclude, typeIds: input.types, years: input.years, sessions: [], papers: input.papers, avoidUsed: input.avoidUsed }),
      ),
    );
    const ctx = { avgMarks: matching.avgMarks || 4, yearsNewestFirst: yearsNewestFirst(lite) };

    const request = toEngineRequest(input, versionId, seed, ctx);
    const result = generatePaper(pool, request, { nodePaths: nodePathsFromTree(tree), mcqTypeIds: mcqTypeIds(types) });

    const short = isShortResult(input, result.totals.totalMarks, result.items.length);
    if (short && !(input.accept && result.items.length > 0)) {
      const titles = new Map(tree.map((n) => [n.id, n.title]));
      const typeNames = new Map(types.map((t) => [t.id, t.name]));
      const eff = effectiveFilters(input, ctx);
      const quick = input.method === "quick";
      return {
        status: "short",
        seed,
        totalMarks: result.totals.totalMarks,
        targetMarks: result.totals.targetMarks,
        askedQuestions: quick ? input.questionCount : null,
        questionCount: result.items.length,
        problems: explainAll(result.shortfall, { topic: (id) => titles.get(id), type: (id) => typeNames.get(id) }),
        fixes: fixesFrom(result.shortfall, {
          targetMarks: engineTargetMarks(input, ctx),
          allowOverBy: input.allowOverBy,
          mixIsAny: eff.mix === "any",
          hasTopicFilter: input.include.length > 0 || input.exclude.length > 0,
          hasTypeFilter: input.types.length > 0,
          hasSourceFilter: input.years.length > 0 || input.papers.length > 0 || input.sessions.length > 0 || (quick && input.spread === "recent"),
          avoidUsed: input.avoidUsed,
          questions: quick && input.questionCount ? { asked: input.questionCount, got: result.items.length } : undefined,
        }),
        canKeep: result.items.length > 0,
      };
    }

    // an exam always has a mark total; a worksheet only when you asked for one
    const keepsTarget = input.method !== "quick";
    paperId = await savePaper({
      title: input.title,
      versionId,
      request: { ...request, builder: { syllabusId: input.syllabusId, kind: input.kind, method: input.method, spread: input.spread, sessions: input.sessions } },
      seed: result.seed,
      engineVersion: result.engineVersion,
      kind: input.kind,
      targetMarks: keepsTarget ? input.targetMarks : input.kind === "exam" ? result.totals.totalMarks : null,
      durationMinutes: input.durationMinutes,
      shortfall: result.shortfall,
      items: result.items.map((i) => ({ question_id: i.questionId, locked: false })),
    });
  } catch (e) {
    if (e instanceof EngineRequestError) return { status: "error", message: "something in those settings doesn't work together. check them and retry." };
    return { status: "error", message: UNREACHABLE };
  }
  if (!paperId) return { status: "error", message: "we built it but couldn't save it. try again in a moment." };

  revalidatePath("/papers");
  redirect(`/papers/${paperId}?new=1`);
}

// ---------------------------------------------------------------------------------------------
// Pick questions / Yearwise
// ---------------------------------------------------------------------------------------------

export type PickMeta = { id: string; number: string | null; sessionId: string | null; variant: string | null };

export type PickListResponse = { status: "ok"; pool: LitePool; meta: PickMeta[] } | { status: "error"; message: string };

/** Every question of a syllabus the signed-in user may pick from, compact (loaded when they open Pick or Yearwise). */
export async function loadPickListAction(syllabusId: string): Promise<PickListResponse> {
  const user = await getUser();
  if (!user) return { status: "error", message: "you're signed out. sign in again and retry." };
  if (!z.guid().safeParse(syllabusId).success) return { status: "error", message: "we couldn't find that syllabus." };
  const catalog = await getCatalog();
  if (catalog.length === 0) return { status: "error", message: UNREACHABLE };
  const pick = findSyllabus(catalog, syllabusId);
  if (!pick) return { status: "error", message: "we couldn't find that syllabus. pick it again." };
  try {
    const versionId = pick.syllabus.version_id;
    const [rows, tree, types] = await Promise.all([loadPoolRows(versionId), requireTree(versionId), loadQuestionTypes()]);
    const index = buildTreeIndex(tree);
    const { pool, kept } = toLitePoolWithRows(rows, index.indexOf, types.map((t) => t.id));
    return { status: "ok", pool, meta: kept.map((r) => ({ id: r.question_id, number: r.question_number, sessionId: r.session_id, variant: r.variant })) };
  } catch {
    return { status: "error", message: UNREACHABLE };
  }
}

export type PickedResponse = { status: "invalid"; message: string; fieldErrors: Record<string, string> } | { status: "error"; message: string };

/** Saves a paper made of exactly the questions the user ticked (kept in the order they were ticked). */
export async function buildPickedPaperAction(raw: PickedInput): Promise<PickedResponse> {
  const user = await getUser();
  if (!user) return { status: "error", message: "you're signed out. sign in again and retry." };

  const parsed = PickedInputSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    return { status: "invalid", message: Object.values(errors)[0] ?? "check the highlighted fields.", fieldErrors: errors };
  }
  const input = parsed.data;
  const catalog = await getCatalog();
  if (catalog.length === 0) return { status: "error", message: UNREACHABLE };
  const pick = findSyllabus(catalog, input.syllabusId);
  if (!pick) return { status: "error", message: "we couldn't find that syllabus. pick it again." };
  const versionId = pick.syllabus.version_id;

  let paperId: string | null;
  try {
    // only questions the signed-in user can see in this syllabus's pool count
    const rows = await loadPoolRows(versionId);
    const marksOf = new Map<string, number>();
    for (const r of rows) if (r.total_marks && Number.isInteger(r.total_marks) && r.total_marks > 0) marksOf.set(r.question_id, r.total_marks);
    if (input.questionIds.some((id) => !marksOf.has(id))) {
      return { status: "invalid", message: "some of those questions aren't available anymore. untick them and try again.", fieldErrors: { questionIds: "some picked questions aren't available anymore." } };
    }
    const total = input.questionIds.reduce((a, id) => a + (marksOf.get(id) ?? 0), 0);
    const seed = randomInt(0, LIMITS.maxSeed);
    // an engine-shaped request, with every question locked so "shuffle" in the editor keeps them
    const request = {
      syllabusVersionId: versionId,
      title: input.title,
      durationMinutes: input.durationMinutes ?? suggestedMinutes(total),
      targetMarks: total,
      allowOverBy: 0,
      topics: { include: [], exclude: [] },
      questionTypes: [],
      difficultyMix: "any",
      excludePreviouslyUsed: false,
      allowParts: false,
      ordering: "progressive",
      seed,
      lockedItems: input.questionIds,
      builder: { syllabusId: input.syllabusId, kind: input.kind, mode: input.mode },
    };
    paperId = await savePaper({
      title: input.title,
      versionId,
      request,
      seed,
      engineVersion: "picked",
      kind: input.kind,
      targetMarks: input.kind === "exam" ? total : null,
      durationMinutes: input.durationMinutes,
      shortfall: null,
      items: input.questionIds.map((id) => ({ question_id: id, locked: true })),
    });
  } catch {
    return { status: "error", message: UNREACHABLE };
  }
  if (!paperId) return { status: "error", message: "we built it but couldn't save it. try again in a moment." };

  revalidatePath("/papers");
  redirect(`/papers/${paperId}?new=1`);
}
