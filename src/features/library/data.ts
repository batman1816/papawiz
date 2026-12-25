import "server-only";
import { unstable_cache } from "next/cache";
import { getCatalog, readPublic, type CatalogBoard } from "@/lib/public-data";
import type { LibraryFile, SubjectItem } from "./merge";

type IndexRow = { syllabus_id: string; files: number };

const cachedIndex = unstable_cache(
  async () => (await readPublic<IndexRow[] | null>("past_papers_index")) ?? [],
  ["past-papers-index-v1"],
  { revalidate: 300, tags: ["library", "catalog"] },
);

const cachedPapers = unstable_cache(
  (syllabusId: string) => readPublic<{ files: LibraryFile[] }>("past_papers", { p_syllabus: syllabusId }),
  ["past-papers-v1"],
  { revalidate: 300, tags: ["library", "catalog"] },
);

/** Every subject that has at least one original PDF students may see, or null when the database can't be reached. */
export async function getSubjects(): Promise<SubjectItem[] | null> {
  const [catalog, index] = await Promise.all([getCatalog(), cachedIndex().catch(() => null)]);
  if (!index || catalog.length === 0) return null;
  const counts = new Map(index.map((r) => [r.syllabus_id, r.files]));
  return allSyllabuses(catalog).flatMap((s) => {
    const files = counts.get(s.id) ?? 0;
    return files > 0 ? [{ ...s, files }] : [];
  });
}

export function allSyllabuses(catalog: readonly CatalogBoard[]) {
  return catalog.flatMap((b) =>
    b.qualifications.flatMap((q) =>
      q.syllabuses.map((s) => ({ id: s.id, code: s.code, subject: s.subject.name, qualId: q.id, qual: q.name, board: b.short_name ?? b.name, yearList: s.years })),
    ),
  );
}

/** The original PDFs of one syllabus, or null when they couldn't be loaded. */
export async function getPaperFiles(syllabusId: string): Promise<LibraryFile[] | null> {
  try {
    return (await cachedPapers(syllabusId)).files;
  } catch {
    return null;
  }
}
