/** Official grade boundaries, highest grade first. Pure. Nothing here estimates: no numbers means no grades. */
export type GradeRow = { grade: string; min: number };
export type Boundary = {
  /** `combined`: the marks of all papers of the subject together. */
  scope: "paper" | "combined";
  /** The board's code for a set of papers, like "BX". Ours start with 0: the board printed none. Not shown to students. */
  option: string | null;
  papers: string[] | null;
  max_mark: number;
  grades: GradeRow[];
};

/**
 * Subjects where the board scales the marks of each paper before adding them up, so raw marks can't be compared with the
 * table for all papers. [first year, last year]. Read from the official lists of 2021 to 2026: there the maximum for all
 * papers is not the sum of the papers' own maximums. docs/grade-boundaries.md says how.
 */
const SCALED: Record<string, readonly [number, number]> = {
  "0417": [0, Infinity], "0452": [0, Infinity], "0455": [0, Infinity], "0610": [0, Infinity], "0620": [0, Infinity], "0625": [0, Infinity],
  "1123": [0, 2023], "2281": [0, Infinity], "4024": [0, 2024], "5054": [2023, Infinity], "5070": [0, Infinity], "5090": [2023, Infinity], "7707": [0, Infinity],
  "9084": [0, Infinity], "9700": [0, Infinity], "9701": [0, Infinity], "9702": [0, Infinity], "9706": [0, Infinity], "9708": [0, 2022],
  "4ET1": [0, 2022], "4MB1": [0, Infinity],
};

export type GradeTables = {
  paper: Boundary | null;
  /** For all papers together: the longest set first. Sets of one paper say nothing new and are left out. */
  together: Boundary[];
  /** Raw marks can't simply be added up for `together`. */
  scaled: boolean;
  /** Pearson publishes the numbers for one International GCSE paper only as a guide. */
  guide: boolean;
};

const papersText = (b: Boundary) => (b.papers ?? []).join(" + ");

/** `key`: the paper's key, like "0625|2024|May/Jun|4|2". */
export function gradeTables(boundaries: readonly Boundary[], key: string): GradeTables {
  const [code = "", year = ""] = key.split("|");
  const range = SCALED[code];
  return {
    paper: boundaries.find((b) => b.scope === "paper") ?? null,
    together: boundaries
      .filter((b) => b.scope === "combined" && b.papers?.length !== 1)
      .sort((a, b) => (b.papers?.length ?? 0) - (a.papers?.length ?? 0) || papersText(a).localeCompare(papersText(b), "en", { numeric: true })),
    scaled: range !== undefined && Number(year) >= range[0] && Number(year) <= range[1],
    guide: /^4[A-Z]/.test(code),
  };
}

/** Which grade a mark gets (null: below the lowest one listed) and how far the next one is (null: it is the top). */
export function gradeFor(grades: readonly GradeRow[], mark: number): { grade: string | null; next: { grade: string; more: number } | null } {
  const at = grades.findIndex((g) => mark >= g.min);
  const above = at === -1 ? grades.at(-1) : grades[at - 1];
  return { grade: grades[at]?.grade ?? null, next: above ? { grade: above.grade, more: above.min - mark } : null };
}

/** Reads what an editor pasted: "A* 72, A 60" or one pair on each line. A string back is what is wrong with it. */
export function parseGrades(text: string, max: number): GradeRow[] | string {
  const words = text.split(/[\s,;:=]+/).filter(Boolean);
  if (words.length === 0) return "type the grades, like: A* 72, A 60, B 48.";
  const rows: GradeRow[] = [];
  for (let i = 0; i < words.length; i += 2) {
    const grade = words[i]!;
    const min = words[i + 1];
    if (!min || !/^\d{1,4}$/.test(min)) return `"${grade}" needs its lowest mark after it, like: ${grade} 60.`;
    if (!/^[A-Za-z0-9]([A-Za-z0-9*+-]{0,11})$/.test(grade)) return `"${grade}" doesn't look like a grade.`;
    if (grade.toUpperCase() !== "U") rows.push({ grade, min: Number(min) });
  }
  rows.sort((a, b) => b.min - a.min);
  if (rows.length === 0 || rows.length > 20) return "type 1 to 20 grades. leave U out.";
  if (new Set(rows.map((r) => r.grade)).size < rows.length) return "one grade is in there twice.";
  if (rows.some((r, i) => i > 0 && r.min === rows[i - 1]!.min)) return "two grades have the same lowest mark.";
  if (rows[0]!.min > max) return `${rows[0]!.grade} starts above the max mark of ${max}.`;
  return rows;
}
