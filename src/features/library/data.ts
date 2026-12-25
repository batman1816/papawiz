import "server-only";
import { unstable_cache } from "next/cache";
import { getCatalog, type CatalogBoard } from "@/lib/public-data";
import { createPublicClient } from "@/lib/supabase/server";
import type { BankPaper, LibraryFile, SubjectItem } from "./merge";

type IndexRow = { syllabus_id: string; papers: number; files: number };

const cachedIndex = unstable_cache(
  async () => {
    const { data, error } = await createPublicClient().rpc("past_papers_index");
    if (error) throw new Error(error.message);
    return (data ?? []) as IndexRow[];
  },
  ["past-papers-index-v1"],
  { revalidate: 300, tags: ["library", "catalog"] },
);

const cachedPapers = unstable_cache(
  async (syllabusId: string) => {
    const { data, error } = await createPublicClient().rpc("past_papers", { p_syllabus: syllabusId });
    if (error) throw new Error(error.message);
    return data as { papers: BankPaper[]; files: LibraryFile[] };
  },
  ["past-papers-v1"],
  { revalidate: 300, tags: ["library", "catalog"] },
);

function yearsText(years: readonly number[]): string {
  if (years.length === 0) return "";
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? String(min) : `${min} to ${max}`;
}

/** Every subject that has at least one paper or PDF, or null when the database can't be reached. */
export async function getSubjects(): Promise<SubjectItem[] | null> {
  const [catalog, index] = await Promise.all([getCatalog(), cachedIndex().catch(() => null)]);
  if (!index || catalog.length === 0) return null;
  const counts = new Map(index.map((r) => [r.syllabus_id, r]));
  return allSyllabuses(catalog).flatMap((s) => {
    const n = counts.get(s.id);
    return n && n.papers + n.files > 0 ? [{ ...s, papers: n.papers, files: n.files, years: yearsText(s.yearList) }] : [];
  });
}

export function allSyllabuses(catalog: readonly CatalogBoard[]) {
  return catalog.flatMap((b) =>
    b.qualifications.flatMap((q) =>
      q.syllabuses.map((s) => ({ id: s.id, code: s.code, subject: s.subject.name, qualId: q.id, qual: q.name, board: b.short_name ?? b.name, yearList: s.years })),
    ),
  );
}

/** The papers of one syllabus, or null when they couldn't be loaded. */
export async function getPastPapers(syllabusId: string): Promise<{ papers: BankPaper[]; files: LibraryFile[] } | null> {
  try {
    return await cachedPapers(syllabusId);
  } catch {
    return null;
  }
}
