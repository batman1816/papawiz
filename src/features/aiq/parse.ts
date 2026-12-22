/**
 * Reads the jsonb the database keeps for an AI question (content / answers / mark_scheme / worked_solution) into plain
 * data. Lenient: the rows can come from older code or from a hand edit, so nothing here throws and nothing is trusted.
 */
import { tidyMathText } from "@/services/ai/solution";
import type { AiqAnswer, AiqListItem, AiqPart, AiqQuestion, AiqSchemeEntry, AiqValidation } from "./types";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 4000): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

export function readParts(content: unknown): AiqPart[] {
  const list = isObj(content) && Array.isArray(content.parts) ? content.parts : [];
  return list.filter(isObj).map((p, i) => ({ label: str(p.label, 12).trim() || String.fromCharCode(97 + i), text: str(p.text), marks: Math.max(0, Math.round(num(p.marks))) }));
}

export function readStem(content: unknown): string {
  return isObj(content) ? str(content.stem, 6000) : "";
}

export function readBasedOn(content: unknown): string | null {
  const v = isObj(content) ? str(content.based_on, 160).trim() : "";
  return v || null;
}

function entries<T>(raw: unknown, pick: (e: Record<string, unknown>) => T | null): T[] {
  const list = isObj(raw) && Array.isArray(raw.entries) ? raw.entries : [];
  return list.filter(isObj).map(pick).filter((e): e is T => e !== null);
}

export function readAnswers(raw: unknown): AiqAnswer[] {
  return entries(raw, (e) => {
    const text = str(e.text, 2000);
    return text ? { part: str(e.part, 12).trim() || null, text } : null;
  });
}

export function readScheme(raw: unknown): AiqSchemeEntry[] {
  return entries(raw, (e) => {
    const text = str(e.text, 2000);
    return text ? { part: str(e.part, 12).trim() || null, text, marks: Math.max(0, Math.round(num(e.marks))) } : null;
  });
}

function readSolution(raw: unknown): AiqQuestion["solution"] {
  if (!isObj(raw)) return null;
  const list = (v: unknown) =>
    (Array.isArray(v) ? v : []).filter(isObj).map((e) => ({ part: str(e.part, 24).trim() || null, text: str(e.text, 2000) })).filter((e) => e.text);
  const steps = list(raw.steps);
  const final = list(raw.final);
  return steps.length > 0 || final.length > 0 ? { steps, final } : null;
}

const VALIDATION: readonly AiqValidation[] = ["passed", "flagged", "unverifiable", "failed"];

/** One AI question as the screens use it. `row` is a database row (or an item of paper_render_data's `ai`). */
export function toQuestion(row: Record<string, unknown>): AiqQuestion {
  const content = row.content;
  const parts = readParts(content);
  const status = VALIDATION.find((s) => s === row.validation_status) ?? "unverifiable";
  const report = isObj(row.validation_report) ? row.validation_report : null;
  const note = report ? str(report.note, 300).trim() : "";
  return {
    id: str(row.id, 60),
    stem: readStem(content),
    parts,
    totalMarks: Math.round(num(row.total_marks, parts.reduce((a, p) => a + p.marks, 0))),
    answers: readAnswers(row.answers),
    markScheme: readScheme(row.mark_scheme),
    solution: readSolution(row.worked_solution),
    validation: status,
    validationNote: note || null,
    difficulty: row.difficulty_relation === "easier" || row.difficulty_relation === "harder" ? row.difficulty_relation : "same",
    basedOn: readBasedOn(content),
  };
}

export function toListItem(row: Record<string, unknown>): AiqListItem {
  const papers = Array.isArray(row.in_papers) ? row.in_papers.filter(isObj) : [];
  return {
    ...toQuestion(row),
    createdAt: str(row.created_at, 40),
    subject: str(row.subject, 120) || null,
    syllabusCode: str(row.syllabus_code, 40) || null,
    syllabusVersionId: str(row.syllabus_version_id, 60) || null,
    board: str(row.board, 80) || null,
    inPapers: papers.map((p) => ({ id: str(p.id, 60), title: str(p.title, 200) })).filter((p) => p.id),
  };
}

/** The question as plain text, for a preview line. */
export function previewOf(q: Pick<AiqQuestion, "stem" | "parts">, max = 140): string {
  const t = tidyMathText([q.stem, ...q.parts.map((p) => `(${p.label}) ${p.text}`)].filter(Boolean).join(" ")).replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
