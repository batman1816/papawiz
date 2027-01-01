import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { CatalogBoard, CatalogQualification, CatalogSyllabus } from "@/lib/public-data";
import type { EnginePoolRow } from "./pool";

export type TreeRow = {
  id: string;
  parent_id: string | null;
  level: string;
  code: string | null;
  title: string;
  sort_order: number;
  depth: number;
  questions: number;
};

export type SourceRow = {
  year: number;
  session_id: string;
  series: string | null;
  paper_number: string | null;
  variant: string | null;
  questions: number;
};

export type QuestionType = { id: string; slug: string; name: string };

export type SyllabusPick = { board: CatalogBoard; qualification: CatalogQualification; syllabus: CatalogSyllabus };

export function findSyllabus(catalog: readonly CatalogBoard[], syllabusId: string | undefined | null): SyllabusPick | null {
  if (!syllabusId) return null;
  for (const board of catalog) {
    for (const qualification of board.qualifications) {
      const syllabus = qualification.syllabuses.find((s) => s.id === syllabusId);
      if (syllabus) return { board, qualification, syllabus };
    }
  }
  return null;
}

export function findByVersion(catalog: readonly CatalogBoard[], versionId: string): SyllabusPick | null {
  for (const board of catalog) {
    for (const qualification of board.qualifications) {
      const syllabus = qualification.syllabuses.find((s) => s.version_id === versionId);
      if (syllabus) return { board, qualification, syllabus };
    }
  }
  return null;
}

/** Topics of a syllabus. Empty if they can't be read. */
export const loadTree = cache(async (versionId: string): Promise<TreeRow[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("syllabus_tree", { p_version: versionId });
  if (error || !Array.isArray(data)) return [];
  return data as TreeRow[];
});

/** For making a paper: a failed read must stop, not look like a syllabus without topics. */
export async function requireTree(versionId: string): Promise<TreeRow[]> {
  const tree = await loadTree(versionId);
  if (tree.length === 0) throw new Error("topics unavailable");
  return tree;
}

/** Past papers of a syllabus. Throws if they can't be read: an empty list would look like "we don't have that paper". */
export const loadSources = cache(async (versionId: string): Promise<SourceRow[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("syllabus_sources", { p_version: versionId });
  if (error || !Array.isArray(data)) throw new Error(error?.message ?? "no past papers came back");
  return data as SourceRow[];
});

/** One answer of the database holds at most this many rows (its max-rows setting). */
const PAGE = 1000;

/** The topics of every question a pool has shown this server. Public, and the same for everyone. */
export const knownTopics = new Map<string, EnginePoolRow["topics"]>();

/** Candidate pool rows (metadata only), all of them. Throws if the database can't be reached. */
export async function loadPoolRows(versionId: string, years?: number[] | null, papers?: string[] | null): Promise<EnginePoolRow[]> {
  const supabase = await createClient();
  const call = (from: number) =>
    supabase
      .rpc("engine_pool", {
        p_version: versionId,
        p_years: years && years.length > 0 ? years : null,
        p_paper_numbers: papers && papers.length > 0 ? papers : null,
      })
      .order("question_id")
      .range(from, from + PAGE - 1);
  const rows: EnginePoolRow[] = [];
  for (;;) {
    let { data, error } = await call(rows.length);
    // The free database can be slow on its first read after a quiet spell; the same read right after is fast.
    if (error?.code === "57014") ({ data, error } = await call(rows.length));
    if (error || !Array.isArray(data)) throw new Error(error?.message ?? "no questions came back");
    rows.push(...(data as EnginePoolRow[]));
    if (data.length < PAGE) break;
  }
  for (const r of rows) knownTopics.set(r.question_id, r.topics);
  return rows;
}

/** The seeded question types (fallback if the table can't be read). */
const FALLBACK_TYPES: QuestionType[] = [
  { id: "6a3a0f80-9090-56cd-a850-696db104b5f9", slug: "multiple_choice", name: "Multiple choice" },
  { id: "4377bb8e-c983-52e8-b9f6-b3bf3c578bde", slug: "short_answer", name: "Short answer" },
  { id: "294b9250-525d-5c8d-ae0c-b77804eb2cca", slug: "structured", name: "Structured" },
  { id: "4744bdf2-e2f8-5453-84e6-f410383cfbaa", slug: "essay", name: "Extended response" },
  { id: "6e75a250-8603-5a49-91ef-f345bf31fdec", slug: "calculation", name: "Calculation" },
  { id: "bfbe5c29-a9c9-56d8-9c57-105f0bd7cf04", slug: "data_response", name: "Data response" },
  { id: "dd71f010-be93-5f4e-b8cd-8ce582231e7f", slug: "diagram_based", name: "Diagram based" },
];

export const loadQuestionTypes = cache(async (): Promise<QuestionType[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("question_types").select("id, slug, name").order("name");
  if (error || !data || data.length === 0) return FALLBACK_TYPES;
  return data as QuestionType[];
});

export function mcqTypeIds(types: readonly QuestionType[]): string[] {
  return types.filter((t) => t.slug === "multiple_choice").map((t) => t.id);
}
