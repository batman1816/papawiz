import "server-only";
import { gunzipSync, gzipSync } from "node:zlib";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { readPublic, type CatalogBoard, type CatalogQualification, type CatalogSyllabus } from "@/lib/public-data";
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

/**
 * What is the same for every student is kept here instead of asked from the free database at every click: it needs up to
 * 7 seconds for a big syllabus. After half an hour the next visitor still gets the kept answer while a new one is fetched.
 */
const KEPT = { revalidate: 1800, tags: ["catalog"] };
const keptTree = unstable_cache((versionId: string) => readPublic<TreeRow[]>("syllabus_tree", { p_version: versionId }), ["syllabus-tree-v1"], KEPT);
const keptSources = unstable_cache((versionId: string) => readPublic<SourceRow[]>("syllabus_sources", { p_version: versionId }), ["syllabus-sources-v1"], KEPT);

/** Topics of a syllabus. Empty if they can't be read. */
export const loadTree = cache(async (versionId: string): Promise<TreeRow[]> => {
  const tree = await keptTree(versionId).catch(() => null);
  return Array.isArray(tree) ? tree : [];
});

/** For making a paper: a failed read must stop, not look like a syllabus without topics. */
export async function requireTree(versionId: string): Promise<TreeRow[]> {
  const tree = await loadTree(versionId);
  if (tree.length === 0) throw new Error("topics unavailable");
  return tree;
}

/** Past papers of a syllabus. Throws if they can't be read: an empty list would look like "we don't have that paper". */
export const loadSources = cache(async (versionId: string): Promise<SourceRow[]> => {
  const sources = await keptSources(versionId);
  if (!Array.isArray(sources)) throw new Error("no past papers came back");
  return sources;
});

type Db = Awaited<ReturnType<typeof createClient>>;

/** All candidate questions of a syllabus (no question text). Kept packed: Next keeps 2 MB at most for one entry. */
async function keptPool(db: Db, versionId: string): Promise<EnginePoolRow[]> {
  // The function only answers signed-in readers, but every one of them gets the same: so the reader isn't part of the key.
  const packed = await unstable_cache(
    async () => {
      const call = () => db.rpc("engine_pool_json", { p_version: versionId });
      let { data, error } = await call();
      // The free database can be slow on its first read after a quiet spell; the same read right after is fast.
      if (error?.code === "57014") ({ data, error } = await call());
      if (error || !Array.isArray(data)) throw new Error(error?.message ?? "no questions came back");
      return gzipSync(JSON.stringify(data)).toString("base64");
    },
    ["engine-pool-v1", versionId],
    KEPT,
  )();
  return JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString()) as EnginePoolRow[];
}

const PAGE = 1000; // the most rows one answer of the database holds

/** The questions this reader has had in a paper, the latest 5,000. */
async function usedQuestions(db: Db): Promise<Set<string>> {
  const used = new Set<string>();
  for (let from = 0; from < 5 * PAGE; from += PAGE) {
    const { data, error } = await db.from("user_question_history").select("question_id").order("last_used_at", { ascending: false }).order("question_id").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data) used.add(r.question_id as string);
    if (data.length < PAGE) break;
  }
  return used;
}

/** Candidate pool rows (metadata only), all of them. Throws if the database can't be reached. */
export const loadPoolRows = cache(async (versionId: string, years?: number[] | null, papers?: string[] | null): Promise<EnginePoolRow[]> => {
  const db = await createClient();
  const [rows, used] = await Promise.all([keptPool(db, versionId), usedQuestions(db)]);
  return rows
    .filter((r) => (!years?.length || (r.year !== null && years.includes(r.year))) && (!papers?.length || (r.paper_number !== null && papers.includes(r.paper_number))))
    .map((r) => ({ ...r, recently_used: used.has(r.question_id) }));
});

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
