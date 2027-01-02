import type { AssetRef } from "./assets";

/** The review queue's filters, kept in the page address so a view can be shared and the back button works. */
export type ReviewFilter = { board?: string; subject?: string; paper?: string; reason?: string };
export type ReviewQuery = ReviewFilter & { page: number };

export const PAGE_SIZE = 20;
/** Past this many questions the person has to type the number before a bulk action runs. */
export const TYPE_TO_CONFIRM_OVER = 100;
export const MAX_BULK = 5000;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REASON = /^[a-z0-9_]{1,60}$/;

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Anything that doesn't look right is dropped: a hand-edited address can't break the page or the queries. */
export function parseReviewQuery(params: Params): ReviewQuery {
  const guid = (k: string) => {
    const v = one(params[k]);
    return v && GUID.test(v) ? v.toLowerCase() : undefined;
  };
  const reason = one(params.reason);
  const page = Number.parseInt(one(params.page) ?? "1", 10);
  return {
    board: guid("board"),
    subject: guid("subject"),
    paper: guid("paper"),
    reason: reason && REASON.test(reason) ? reason : undefined,
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 1000) : 1,
  };
}

/** `/admin/review?...` with the filter (and page) given; empty values are left out. */
export function reviewHref(q: Partial<ReviewQuery>): string {
  const p = new URLSearchParams();
  for (const k of ["board", "subject", "paper", "reason"] as const) {
    const v = q[k];
    if (v) p.set(k, v);
  }
  if (q.page && q.page > 1) p.set("page", String(q.page));
  const s = p.toString();
  return s ? `/admin/review?${s}` : "/admin/review";
}

/** Does this bulk action need the number typed in? */
export function needsTypedNumber(count: number): boolean {
  return count > TYPE_TO_CONFIRM_OVER;
}

/** Is what was typed exactly the number of questions (digits only, spaces and commas ignored)? */
export function typedNumberMatches(typed: string, count: number): boolean {
  const clean = typed.replace(/[\s,]/g, "");
  return /^\d+$/.test(clean) && Number(clean) === count;
}

export type Facet = { id: string; name: string; n: number };
export type PaperFacet = { id: string; label: string; n: number };
export type Facets = {
  total: number;
  approvable: number;
  boards: Facet[];
  subjects: Facet[];
  papers: PaperFacet[];
  reasons: { reason: string; n: number }[];
};

export type ReviewReason = { reason: string; confidence: number | null; details: unknown };
export type ReviewPart = { id: string; label: string; marks: number };
export type ReviewItem = {
  id: string;
  number: string;
  marks: number;
  licence: string;
  confidence: number | null;
  paper_id: string | null;
  paper: string;
  syllabus: string;
  subject: string;
  board: string;
  file: string | null;
  approvable: boolean;
  reasons: ReviewReason[];
  assets: AssetRef[];
  parts: ReviewPart[];
  reporters: number;
};
export type ReviewList = { total: number; items: ReviewItem[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);

export function parseFacets(data: unknown): Facets {
  const d = isObj(data) ? data : {};
  const facet = (v: unknown): Facet[] => arr(v).map((x) => ({ id: String(x.id), name: String(x.name ?? ""), n: Number(x.n ?? 0) }));
  return {
    total: Number(d.total ?? 0),
    approvable: Number(d.approvable ?? 0),
    boards: facet(d.boards),
    subjects: facet(d.subjects),
    papers: arr(d.papers).map((x) => ({ id: String(x.id), label: String(x.label ?? ""), n: Number(x.n ?? 0) })),
    reasons: arr(d.reasons).map((x) => ({ reason: String(x.reason), n: Number(x.n ?? 0) })),
  };
}

export function parseReviewList(data: unknown): ReviewList {
  const d = isObj(data) ? data : {};
  const items = arr(d.items).map((q): ReviewItem => ({
    id: String(q.id),
    number: String(q.number ?? "?"),
    marks: Number(q.marks ?? 0),
    licence: String(q.licence ?? ""),
    confidence: typeof q.confidence === "number" ? q.confidence : null,
    paper_id: typeof q.paper_id === "string" ? q.paper_id : null,
    paper: String(q.paper ?? ""),
    syllabus: String(q.syllabus ?? ""),
    subject: String(q.subject ?? ""),
    board: String(q.board ?? ""),
    file: typeof q.file === "string" ? q.file : null,
    approvable: q.approvable === true,
    reasons: arr(q.reasons).map((r) => ({ reason: String(r.reason), confidence: typeof r.confidence === "number" ? r.confidence : null, details: r.details ?? null })),
    assets: arr(q.assets).map((a) => ({ kind: String(a.kind), path: String(a.path), mime: typeof a.mime === "string" ? a.mime : null })),
    parts: arr(q.parts).map((p) => ({ id: String(p.id), label: String(p.label ?? ""), marks: Number(p.marks ?? 0) })),
    reporters: Number(q.reporters ?? 0),
  }));
  return { total: Number(d.total ?? 0), items };
}

/** The flags written by tools/quality (supabase/data-fixes/sorting_flags.sql), doubtful first. */
const SORTED: Record<string, string> = { sorted_broken: "looks broken", sorted_look: "worth a look", sorted_clean: "looks clean" };

/** "low confidence boundary" for `low_confidence_boundary`. */
export const reasonWords = (reason: string) => (reason === "none" ? "no flag" : (SORTED[reason] ?? reason.replace(/_/g, " ")));

/** The sorting's flags lead the list, in the order above; the rest stay as they came. */
export function sortedFirst<T extends { reason: string }>(reasons: T[]): T[] {
  const order = Object.keys(SORTED);
  const rank = (r: T) => (order.indexOf(r.reason) + 1 || order.length + 1);
  return [...reasons].sort((a, b) => rank(a) - rank(b));
}

/** A one-line description of a filter for the restore-point list: "mathematics · 0580 May/June 2023 paper 4/2 · missing marks". */
export function describeFilter(
  f: ReviewFilter,
  names: { board?: string; subject?: string; paper?: string },
): string {
  const bits = [names.board, names.subject, names.paper, f.reason ? reasonWords(f.reason) : null].filter(Boolean);
  return bits.length ? bits.join(" · ") : "everything waiting";
}
