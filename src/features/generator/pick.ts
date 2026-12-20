/**
 * The question list of "Pick questions" and "Yearwise": rows, search, filtering and ordering.
 * Pure. The list is built from the compact pool plus the ids the server sends with it.
 */
import { passes, type LiteFilters, type LitePool } from "./estimate";
import type { PickMeta } from "./actions";

export type Diff = "easy" | "medium" | "hard";
const DIFFS: readonly Diff[] = ["easy", "medium", "hard"];

export type PickRow = {
  /** Position in the pool (and in `meta`). */
  at: number;
  id: string;
  number: string | null;
  marks: number;
  difficulty: Diff;
  type: number;
  year: number;
  session: string | null;
  sessionId: string | null;
  paper: string | null;
  variant: string | null;
  used: boolean;
  /** Topic numbers (position in the tree), main topics first. */
  tags: readonly number[];
};

export function toPickRows(pool: LitePool, meta: readonly PickMeta[]): PickRow[] {
  const out: PickRow[] = [];
  pool.q.forEach((q, at) => {
    const m = meta[at];
    if (!m) return;
    out.push({
      at,
      id: m.id,
      number: m.number,
      marks: q[0],
      difficulty: DIFFS[q[1]] ?? "medium",
      type: q[2],
      year: q[3],
      session: q[4] >= 0 ? (pool.sessions[q[4]] ?? null) : null,
      sessionId: m.sessionId,
      paper: q[5] >= 0 ? (pool.papers[q[5]] ?? null) : null,
      variant: m.variant,
      used: q[6] === 1,
      tags: q[8],
    });
  });
  return out;
}

function leadingNumber(s: string | null): number {
  const n = parseInt(s ?? "", 10);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

/** Newest year first, then session, paper, variant, and question numbers in order (1, 2, 10, not 1, 10, 2). */
export function comparePick(a: PickRow, b: PickRow): number {
  return (
    b.year - a.year ||
    (a.session ?? "").localeCompare(b.session ?? "") ||
    (a.paper ?? "").localeCompare(b.paper ?? "", undefined, { numeric: true }) ||
    (a.variant ?? "").localeCompare(b.variant ?? "", undefined, { numeric: true }) ||
    leadingNumber(a.number) - leadingNumber(b.number) ||
    (a.number ?? "").localeCompare(b.number ?? "", undefined, { numeric: true })
  );
}

/** A lowercase string per row to search in: source, number, marks, difficulty, type and topic names. */
export function haystack(r: PickRow, names: { type: (i: number) => string | undefined; topic: (tag: number) => string | undefined }): string {
  const topics = r.tags.map((t) => names.topic(t) ?? "").join(" ");
  return [
    r.year || "",
    r.session ?? "",
    r.paper ? `paper ${r.paper} p${r.paper}` : "",
    r.variant ? `v${r.variant} variant ${r.variant}` : "",
    r.paper && r.variant ? `${r.paper}${r.variant}` : "",
    r.number ? `q${r.number} question ${r.number} ${r.number}` : "",
    `${r.marks} ${r.marks === 1 ? "mark" : "marks"}`,
    r.difficulty,
    names.type(r.type) ?? "",
    topics,
  ]
    .join(" ")
    .toLowerCase();
}

export type PickQuery = {
  filters: LiteFilters;
  /** Difficulties to show (empty = all). */
  difficulties: ReadonlySet<Diff>;
  text: string;
  /** Yearwise: one past paper. */
  source: { year: number; sessionId: string | null; paper: string | null; variant: string | null } | null;
};

/** The rows that pass every filter and the search words (each word must appear), in reading order. */
export function queryPick(rows: readonly PickRow[], pool: LitePool, hay: readonly string[], q: PickQuery): PickRow[] {
  const words = q.text.toLowerCase().split(/\s+/).filter(Boolean);
  const out: PickRow[] = [];
  for (const r of rows) {
    if (q.source) {
      const s = q.source;
      if (r.year !== s.year || r.sessionId !== s.sessionId || r.paper !== s.paper || r.variant !== s.variant) continue;
    }
    if (q.difficulties.size > 0 && !q.difficulties.has(r.difficulty)) continue;
    if (!passes(pool.q[r.at]!, q.filters)) continue;
    if (words.length > 0) {
      const h = hay[r.at] ?? "";
      if (!words.every((w) => h.includes(w))) continue;
    }
    out.push(r);
  }
  return out.sort(comparePick);
}

export function totalMarks(rows: readonly PickRow[], ids: readonly string[]): number {
  const marks = new Map(rows.map((r) => [r.id, r.marks]));
  return ids.reduce((a, id) => a + (marks.get(id) ?? 0), 0);
}

/** "2023 May/Jun · paper 2 (v3)" */
export function sourceLabel(r: Pick<PickRow, "year" | "session" | "paper" | "variant">): string {
  const parts = [r.year ? String(r.year) : null, r.session];
  const paper = r.paper ? `paper ${r.paper}${r.variant ? ` (v${r.variant})` : ""}` : null;
  return [parts.filter(Boolean).join(" "), paper].filter(Boolean).join(" · ");
}
