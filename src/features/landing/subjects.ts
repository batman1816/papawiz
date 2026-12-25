import type { CatalogBoard } from "@/lib/public-data";

export type SubjectRow = { id: string; code: string; name: string };
export type SubjectList = { key: string; board: string; name: string; rows: SubjectRow[] };
export type SubjectLevel = { key: string; label: string; lists: SubjectList[] };

const LEVELS: { key: string; label: string; quals: string[] }[] = [
  { key: "igcse", label: "IGCSE", quals: ["igcse", "international-gcse"] },
  { key: "o-level", label: "O Level", quals: ["o-level"] },
  { key: "a-level", label: "A Level", quals: ["as-a-level", "international-a-level"] },
];

/** "Mathematics (Syllabus D)" -> "Mathematics": the code next to it says the rest. */
export function shortTitle(title: string): string {
  if (/^information and communication technology$/i.test(title)) return "ICT";
  return title.replace(/\s*\([^)]*\)\s*$/, "") || title;
}

/** The live catalogue as levels for the home page: only subjects that have questions, and no empty lists. */
export function subjectLevels(catalog: CatalogBoard[]): SubjectLevel[] {
  const quals = catalog
    .filter((b) => !/\(sample\)/i.test(b.name))
    .flatMap((b) => b.qualifications.map((q) => ({ ...q, board: b.short_name ?? b.name })));
  return LEVELS.map(({ key, label, quals: slugs }) => ({
    key,
    label,
    lists: slugs
      .flatMap((slug) => quals.filter((q) => q.slug === slug))
      .map((q) => ({
        key: q.id,
        board: q.board,
        name: q.name.replace(/^(Cambridge|Pearson Edexcel)\s+/i, ""),
        rows: q.syllabuses.filter((s) => s.questions > 0).map((s) => ({ id: s.id, code: s.code, name: shortTitle(s.title) })),
      }))
      .filter((l) => l.rows.length > 0),
  })).filter((l) => l.lists.length > 0);
}

/** Subjects with questions, and the first and last year we hold. Null when the catalogue could not be loaded. */
export function catalogFacts(catalog: CatalogBoard[]): { subjects: number; from: number; to: number; years: number[] } | null {
  const live = catalog.flatMap((b) => b.qualifications.flatMap((q) => q.syllabuses.filter((s) => s.questions > 0)));
  const years = [...new Set(live.flatMap((s) => s.years ?? []))].sort((a, b) => a - b);
  if (live.length === 0 || years.length === 0) return null;
  return { subjects: live.length, from: years[0]!, to: years.at(-1)!, years };
}
