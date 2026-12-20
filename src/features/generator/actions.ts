"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";
import { EngineRequestError, generatePaper } from "@/services/exam-engine";
import { findSyllabus, loadPoolRows, loadQuestionTypes, loadTree, mcqTypeIds } from "./data";
import { nodePathsFromTree, toCandidateUnits } from "./pool";
import { BuilderInputSchema, LIMITS, fieldErrors, toEngineRequest, type BuilderInput } from "./request";
import { explainAll, fixesFrom, type Fix, type PlainShortfall } from "./shortfall";

export type BuildResponse =
  | { status: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { status: "error"; message: string }
  | {
      status: "short";
      seed: number;
      totalMarks: number;
      targetMarks: number;
      questionCount: number;
      problems: PlainShortfall[];
      fixes: Fix[];
      /** False when there is nothing to keep (no questions at all). */
      canKeep: boolean;
    };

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

  const pick = findSyllabus(await getCatalog(), input.syllabusId);
  if (!pick) return { status: "error", message: "we couldn't find that syllabus. pick it again." };
  const versionId = pick.syllabus.version_id;

  let paperId: string;
  try {
    const [rows, tree, types] = await Promise.all([loadPoolRows(versionId, input.years, input.papers), loadTree(versionId), loadQuestionTypes()]);
    const pool = toCandidateUnits(rows);
    const seed = input.seed ?? randomInt(0, LIMITS.maxSeed);
    const request = toEngineRequest(input, versionId, seed);
    const result = generatePaper(pool, request, { nodePaths: nodePathsFromTree(tree), mcqTypeIds: mcqTypeIds(types) });

    const short = result.items.length === 0 || result.totals.totalMarks < result.totals.targetMarks;
    if (short && !(input.accept && result.items.length > 0)) {
      const titles = new Map(tree.map((n) => [n.id, n.title]));
      const typeNames = new Map(types.map((t) => [t.id, t.name]));
      return {
        status: "short",
        seed,
        totalMarks: result.totals.totalMarks,
        targetMarks: result.totals.targetMarks,
        questionCount: result.items.length,
        problems: explainAll(result.shortfall, { topic: (id) => titles.get(id), type: (id) => typeNames.get(id) }),
        fixes: fixesFrom(result.shortfall, {
          targetMarks: input.targetMarks,
          allowOverBy: input.allowOverBy,
          mixIsAny: input.mix === "any",
          hasTopicFilter: input.include.length > 0 || input.exclude.length > 0,
          hasTypeFilter: input.types.length > 0,
          hasSourceFilter: input.years.length > 0 || input.papers.length > 0,
          avoidUsed: input.avoidUsed,
        }),
        canKeep: result.items.length > 0,
      };
    }

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("save_paper", {
      p_paper: null,
      p: {
        title: input.title,
        syllabus_version_id: versionId,
        request: { ...request, builder: { syllabusId: input.syllabusId } },
        seed: result.seed,
        engine_version: result.engineVersion,
        target_marks: input.targetMarks,
        duration_minutes: input.durationMinutes,
        instructions: null,
        shortfall: result.shortfall.length > 0 ? result.shortfall : null,
        items: result.items.map((i) => ({ question_id: i.questionId, locked: false })),
      },
    });
    if (error || typeof data !== "string") {
      return { status: "error", message: "we built it but couldn't save it. try again in a moment." };
    }
    paperId = data;
  } catch (e) {
    if (e instanceof EngineRequestError) return { status: "error", message: "something in those settings doesn't work together. check them and retry." };
    return { status: "error", message: "couldn't reach the question bank. try again in a moment." };
  }

  revalidatePath("/papers");
  redirect(`/papers/${paperId}?new=1`);
}
