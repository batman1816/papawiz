import type { AssetRef } from "./assets";

export type QueuePart = { id: string; label: string; marks: number };

export type ReportedQuestion = {
  question_id: string;
  number: string;
  marks: number;
  status: string;
  /** How many different people reported it (never who). */
  people: number;
  reports: number;
  last_at: string;
  reasons: Record<string, number>;
  notes: string[];
  paper: string;
  subject: string;
  board: string;
  assets: AssetRef[];
  parts: QueuePart[];
};

export type ReportedAi = { id: string; reasons: string[]; note: string | null; shared_text: string | null; at: string };

export type ReportsQueue = { questions: ReportedQuestion[]; ai: ReportedAi[]; total_questions: number; total_ai: number };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads `rpc/reports_queue` defensively: a bad row is skipped instead of breaking the page. */
export function parseQueue(data: unknown): ReportsQueue {
  const d = isObj(data) ? data : {};
  const questions = (Array.isArray(d.questions) ? d.questions : []).filter(isObj).map((q): ReportedQuestion => ({
    question_id: String(q.question_id),
    number: String(q.number ?? "?"),
    marks: Number(q.marks ?? 0),
    status: String(q.status ?? ""),
    people: Number(q.people ?? 0),
    reports: Number(q.reports ?? 0),
    last_at: String(q.last_at ?? ""),
    reasons: isObj(q.reasons) ? Object.fromEntries(Object.entries(q.reasons).map(([k, v]) => [k, Number(v)])) : {},
    notes: Array.isArray(q.notes) ? q.notes.filter((n): n is string => typeof n === "string") : [],
    paper: String(q.paper ?? ""),
    subject: String(q.subject ?? ""),
    board: String(q.board ?? ""),
    assets: (Array.isArray(q.assets) ? q.assets : []).filter(isObj).map((a) => ({ kind: String(a.kind), path: String(a.path), mime: typeof a.mime === "string" ? a.mime : null })),
    parts: (Array.isArray(q.parts) ? q.parts : []).filter(isObj).map((p) => ({ id: String(p.id), label: String(p.label ?? ""), marks: Number(p.marks ?? 0) })),
  }));
  const ai = (Array.isArray(d.ai) ? d.ai : []).filter(isObj).map((r): ReportedAi => ({
    id: String(r.id),
    reasons: Array.isArray(r.reasons) ? r.reasons.filter((x): x is string => typeof x === "string") : [],
    note: typeof r.note === "string" ? r.note : null,
    shared_text: typeof r.shared_text === "string" ? r.shared_text : null,
    at: String(r.at ?? ""),
  }));
  return { questions, ai, total_questions: Number(d.total_questions ?? 0), total_ai: Number(d.total_ai ?? 0) };
}
