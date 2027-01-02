import { UK_MATHS, type FileKind } from "./parse-name";

/** Turning the original PDFs into one tidy list per year. Pure. */
export type LibraryFile = { id: string; kind: FileKind; year: number; series: string; paper_number: string | null; variant: string | null; file_name: string };
/** All a page needs for a link. A subject can have 1,800 files, and this list goes to the phone. */
export type FileRef = Pick<LibraryFile, "id" | "kind">;
export type PaperEntry = { key: string; paper: string | null; variant: string | null; files: FileRef[] };
export type SessionEntry = { series: string; papers: PaperEntry[]; extras: FileRef[] };
export type YearEntry = { year: number; sessions: SessionEntry[] };

const SERIES_ORDER = ["Oct/Nov", "May/Jun", "Feb/Mar", "Jan"];
const KIND_ORDER: FileKind[] = ["question_paper", "mark_scheme", "insert", "examiner_report", "grade_thresholds", "other"];
const natural = (a: string | null, b: string | null) => (a ?? "").localeCompare(b ?? "", "en", { numeric: true });

export function mergeYears(files: readonly LibraryFile[]): YearEntry[] {
  type Full = Omit<PaperEntry, "files"> & { files: LibraryFile[] };
  const years = new Map<number, Map<string, { papers: Map<string, Full>; extras: LibraryFile[] }>>();
  const session = (year: number, series: string) => {
    const y = years.get(year) ?? years.set(year, new Map()).get(year)!;
    return y.get(series) ?? y.set(series, { papers: new Map(), extras: [] }).get(series)!;
  };
  const entry = (year: number, series: string, paper: string | null, variant: string | null) => {
    const s = session(year, series);
    const key = `${paper ?? ""}|${variant ?? ""}`;
    return s.papers.get(key) ?? s.papers.set(key, { key, paper, variant, files: [] }).get(key)!;
  };
  for (const f of files) {
    if (f.paper_number) entry(f.year, f.series, f.paper_number, f.variant).files.push(f);
    else session(f.year, f.series).extras.push(f);
  }
  const byKind = (a: LibraryFile, b: LibraryFile) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || natural(a.file_name, b.file_name);
  const refs = (files: LibraryFile[]): FileRef[] => [...files].sort(byKind).map(({ id, kind }) => ({ id, kind }));
  return [...years]
    .sort((a, b) => b[0] - a[0])
    .map(([year, sessions]) => ({
      year,
      sessions: [...sessions]
        .sort((a, b) => SERIES_ORDER.indexOf(a[0]) - SERIES_ORDER.indexOf(b[0]))
        .map(([series, s]) => ({
          series,
          papers: [...s.papers.values()].map((p) => ({ ...p, files: refs(p.files) })).sort((a, b) => natural(a.paper, b.paper) || natural(a.variant, b.variant)),
          extras: refs(s.extras),
        })),
    }));
}

/** The name students use: Paper 42, Paper 1HR, WMA11, C4 (6666). */
export function paperName(code: string, paper: string | null, variant: string | null): string {
  if (!paper) return "Paper";
  if (UK_MATHS[paper]) return `${UK_MATHS[paper]} (${paper})`;
  if (/^6([A-Z]{2}|00)\d{1,2}$/.test(paper)) return paper;
  if (/^W[A-Z]{2}\d{2}$/.test(paper)) return variant ? `${paper} (${variant})` : paper;
  return `Paper ${paper}${/^\d{4}$/.test(code) || variant === "R" ? (variant ?? "") : variant ? ` (${variant})` : ""}`;
}

const SESSION_WORDS: Record<string, string> = { Jan: "January", "Feb/Mar": "February / March", "May/Jun": "May / June", "Oct/Nov": "October / November" };
export const sessionName = (series: string) => SESSION_WORDS[series] ?? series;

const bare = (s: string | null) => (s ?? "").replace(/\s/g, "").toUpperCase();

/** The paper itself, whatever file it is in. The same text the database makes (`paper_key_of`). */
export const paperKey = (code: string, year: number, series: string, paper: string, variant: string | null) => [code.toUpperCase(), year, series, bare(paper), bare(variant)].join("|");
/** A key in words, and the list it is in: "0625 paper 42, May / June 2023". */
export function keyPlace(key: string): { name: string; href: string } {
  const [code = "", year = "", series = "", paper = "", variant = ""] = key.split("|");
  return {
    name: `${code} ${paperName(code, paper, variant || null).replace(/^P/, "p")}, ${sessionName(series)} ${year}`,
    href: `/past-papers/${encodeURIComponent(code)}?year=${year}#s-${year}-${series}`,
  };
}
export const sessionKey = (code: string, year: number, series: string) => [code.toUpperCase(), year, series].join("|");

export type SubjectItem = { id: string; code: string; subject: string; qualId: string; qual: string; board: string; files: number };

/** Every word must be found somewhere in the name, code, level or board. */
export function matchSubjects<T extends { code: string; subject: string; qual: string; board: string }>(items: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const alias = (w: string) => (w === "math" || w === "maths" ? "math" : w === "ict" ? "information and communication" : w === "cs" ? "computer science" : w);
  return items.filter((i) => {
    const hay = `${i.code} ${i.subject} ${i.qual} ${i.board}`.toLowerCase();
    return words.every((w) => hay.includes(w) || hay.includes(alias(w)));
  });
}

/** "Pearson Edexcel International GCSE" → "Edexcel International GCSE" */
export const shortLevel = (name: string) => name.replace(/^Pearson /, "").replace(/ International AS & A Level$/, " AS & A Level");
