/** Official grade boundaries, highest grade first. Pure. Nothing here estimates: no numbers means no grades. */
export type GradeRow = { grade: string; min: number };
export type Boundary = {
  /** `combined`: the marks of all papers of the subject together. */
  scope: "paper" | "combined";
  /** The board's code for a set of papers, like "BX". */
  option: string | null;
  papers: string[] | null;
  max_mark: number;
  grades: GradeRow[];
};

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
