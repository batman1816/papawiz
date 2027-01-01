import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCatalog } from "@/lib/public-data";
import { findByVersion, knownTopics, loadPoolRows, loadQuestionTypes, loadTree, type TreeRow } from "@/features/generator/data";
import type { EnginePoolRow } from "@/features/generator/pool";
import { explainAll, type PlainShortfall } from "@/features/generator/shortfall";
import { pictureHref } from "@/features/pictures/address";
import { cropAsset, type RenderData } from "@/features/pdf/types";
import type { Shortfall } from "@/services/exam-engine";
import { toQuestion } from "@/features/aiq/parse";
import type { AiqQuestion } from "@/features/aiq/types";
import { DEFAULT_INSTRUCTIONS, instructionLines, sourceLabel } from "./format";

export type PaperViewItem = {
  /** The past-paper question, or null for an AI-made one (then `aiQuestionId` is set). */
  questionId: string | null;
  aiQuestionId: string | null;
  /** One per item, whichever kind: "q:<id>" or "ai:<id>". For React keys and for finding the item again. */
  key: string;
  /** The AI-made question's text, parts, marks, answers and check; null for past-paper questions. */
  ai: AiqQuestion | null;
  number: number;
  marks: number;
  /** What the exam board gave this question; `marks` differs when the teacher re-marked it. */
  naturalMarks: number;
  marksOverride: number | null;
  difficulty: string | null;
  type: string | null;
  topic: string | null;
  source: string;
  locked: boolean;
  cropUrl: string | null;
};

export type PaperView = {
  id: string;
  title: string;
  kind: "exam" | "worksheet";
  templateId: string | null;
  durationMinutes: number | null;
  targetMarks: number | null;
  totalMarks: number;
  instructions: string[];
  customInstructions: boolean;
  createdAt: string;
  syllabus: { id: string | null; code: string; subject: string; qualification: string; board: string } | null;
  notes: PlainShortfall[];
  items: PaperViewItem[];
};

type PaperRow = { id: string; syllabus_version_id: string; shortfall: unknown; request: Record<string, unknown> | null };

/** The deepest primary topic of a question (else its deepest topic), as a title. */
export function topicTitle(row: Pick<EnginePoolRow, "topics"> | undefined, titles: Map<string, TreeRow>): string | null {
  const topics = row?.topics ?? [];
  if (topics.length === 0) return null;
  const pool = topics.some((t) => t.primary) ? topics.filter((t) => t.primary) : topics;
  const best = [...pool].sort((a, b) => (b.path?.split(".").length ?? 0) - (a.path?.split(".").length ?? 0))[0];
  return best ? (titles.get(best.id)?.title ?? null) : null;
}

/** Everything the paper page shows. Null when the paper isn't the caller's. */
export async function loadPaperView(supabase: SupabaseClient, id: string, userId: string): Promise<PaperView | null> {
  const [{ data: renderData, error }, { data: row }] = await Promise.all([
    supabase.rpc("paper_render_data", { p_paper: id }),
    supabase.from("generated_papers").select("id, syllabus_version_id, shortfall, request").eq("id", id).maybeSingle<PaperRow>(),
  ]);
  if (error) throw new Error(error.message);
  const render = renderData as RenderData | null;
  if (!render || !row || render.paper.user_id !== userId) return null;

  const versionId = row.syllabus_version_id;
  const sources = (row.request?.sources ?? null) as { years?: number[]; paperNumbers?: string[] } | null;
  // The question bank is big and slow to read, and here it only names topics: read it only for a question we haven't seen.
  const ids = render.items.flatMap((i) => (i.question_id ? [i.question_id] : []));
  const [tree, , types, catalog] = await Promise.all([
    loadTree(versionId),
    ids.every((q) => knownTopics.has(q))
      ? null
      : loadPoolRows(versionId, sources?.years ?? null, sources?.paperNumbers ?? null).then(
          () => ids.forEach((q) => knownTopics.has(q) || knownTopics.set(q, [])),
          () => undefined,
        ),
    loadQuestionTypes(),
    getCatalog(),
  ]);
  const nodes = new Map(tree.map((n) => [n.id, n]));
  const pick = findByVersion(catalog, versionId);
  const code = render.syllabus?.code ?? null;

  const storedShortfall = Array.isArray(row.shortfall) ? (row.shortfall as Shortfall[]) : [];
  // Marks shortfalls are shown live (total vs target); keep the notes about the mix.
  const notes = explainAll(
    storedShortfall.filter((s) => !["TOTAL_UNDER_TARGET", "EXACT_TOTAL_UNREACHABLE", "TOTAL_MARKS_UNAVAILABLE"].includes(s.code)),
    { topic: (k) => nodes.get(k)?.title, type: (k) => types.find((t) => t.id === k)?.name },
  );

  return {
    id: render.paper.id,
    title: render.paper.title,
    kind: (render.paper as { kind?: string }).kind === "worksheet" ? "worksheet" : "exam",
    templateId: (render.paper as { template_id?: string | null }).template_id ?? null,
    durationMinutes: render.paper.duration_minutes,
    targetMarks: render.paper.target_marks,
    totalMarks: render.paper.total_marks,
    instructions: instructionLines(render.paper.instructions),
    customInstructions: instructionLines(render.paper.instructions).join("\n") !== DEFAULT_INSTRUCTIONS.join("\n"),
    createdAt: render.paper.created_at,
    syllabus: render.syllabus
      ? {
          id: pick?.syllabus.id ?? null,
          code: render.syllabus.code,
          subject: render.syllabus.subject,
          qualification: render.syllabus.qualification,
          board: render.syllabus.board_short ?? render.syllabus.board,
        }
      : null,
    notes,
    items: render.items.map((it, i) => {
      const asset = cropAsset(it);
      const aiQuestionId = it.ai_question_id ?? null;
      const ai = it.ai && aiQuestionId ? toQuestion({ ...(it.ai as Record<string, unknown>), id: aiQuestionId }) : null;
      return {
        questionId: it.question_id,
        aiQuestionId,
        key: aiQuestionId ? `ai:${aiQuestionId}` : `q:${it.question_id}`,
        ai,
        number: i + 1,
        marks: it.marks,
        naturalMarks: (it as { natural_marks?: number | null }).natural_marks ?? it.marks,
        marksOverride: (it as { marks_override?: number | null }).marks_override ?? null,
        difficulty: it.difficulty,
        type: it.type,
        topic: it.question_id ? topicTitle({ topics: knownTopics.get(it.question_id) ?? [] }, nodes) : null,
        source: ai ? (ai.basedOn ? `AI-made, based on ${ai.basedOn}` : "AI-made") : sourceLabel(code, it.source, it.question_number),
        locked: it.locked,
        cropUrl: asset ? pictureHref(asset.path) : null,
      };
    }),
  };
}
