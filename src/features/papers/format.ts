/** Small display helpers shared by the paper pages and the PDF. Pure. */

export type SourceInfo = {
  year?: number | null;
  series?: string | null;
  paper?: string | null;
  variant?: string | null;
  component?: string | null;
};

/** "0580 · May/Jun 2023 · paper 4 v2 · Q5" (parts that are unknown are left out). */
export function sourceLabel(code: string | null | undefined, src: SourceInfo | null | undefined, questionNumber?: string | null): string {
  const bits: string[] = [];
  if (code) bits.push(code);
  const when = [src?.series, src?.year].filter((v) => v !== null && v !== undefined && v !== "").join(" ");
  if (when) bits.push(when);
  if (src?.paper) bits.push(`paper ${src.paper}${src.variant ? ` v${src.variant}` : ""}`);
  if (questionNumber) bits.push(`Q${questionNumber}`);
  return bits.join(" \u00b7 ");
}

/** Long form for the teacher copy: "Cambridge · 0580 · May/Jun 2023 · paper 4, variant 2 · question 5". */
export function sourceLong(board: string | null | undefined, code: string | null | undefined, src: SourceInfo | null | undefined, questionNumber?: string | null): string {
  const bits: string[] = [];
  if (board) bits.push(board);
  if (code) bits.push(code);
  const when = [src?.series, src?.year].filter((v) => v !== null && v !== undefined && v !== "").join(" ");
  if (when) bits.push(when);
  if (src?.paper) bits.push(`paper ${src.paper}${src.variant ? `, variant ${src.variant}` : ""}`);
  if (questionNumber) bits.push(`question ${questionNumber}`);
  return bits.length > 0 ? bits.join(" \u00b7 ") : "source not recorded";
}

export const DEFAULT_INSTRUCTIONS = [
  "Answer all questions.",
  "Write your answers in the spaces provided.",
  "The number of marks for each question or part question is shown in brackets.",
] as const;

/** Instructions stored on a paper (an array of lines) or the defaults. */
export function instructionLines(value: unknown): string[] {
  if (Array.isArray(value)) {
    const lines = value.filter((v): v is string => typeof v === "string").map((s) => s.trim()).filter(Boolean);
    if (lines.length > 0) return lines.slice(0, 20);
  }
  if (value && typeof value === "object" && Array.isArray((value as { lines?: unknown }).lines)) {
    return instructionLines((value as { lines: unknown }).lines);
  }
  return [...DEFAULT_INSTRUCTIONS];
}

const DIFF_LABEL: Record<string, string> = { easy: "easy", medium: "medium", hard: "hard" };

export function difficultyLabel(d: string | null | undefined): string {
  return d ? (DIFF_LABEL[d] ?? d) : "unrated";
}

/** "multiple_choice" -> "multiple choice". */
export function typeLabel(slug: string | null | undefined): string {
  if (!slug) return "question";
  if (slug === "essay") return "extended response";
  return slug.replace(/_/g, " ");
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }).toLowerCase();
}
