/** Links that open one past paper in the builder with its questions already ticked. */
export type OpenPaper = { year: number; series: string; paper: string | null; variant: string | null };

export function openPaperHref(syllabusId: string, p: OpenPaper): string {
  const q = new URLSearchParams({ syllabus: syllabusId, year: String(p.year), session: p.series });
  if (p.paper) q.set("paper", p.paper);
  if (p.variant) q.set("variant", p.variant);
  return `/generate?${q}`;
}

/**
 * The builder address with every parameter it was opened with, in the same order. Sign-in sends people
 * back here, so nothing in the link may be lost on the way.
 */
export function generateHref(params: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) q.append(key, v);
  }
  const text = q.toString();
  return text ? `/generate?${text}` : "/generate";
}

type Params = { year?: string; session?: string; paper?: string; variant?: string };
type Source = { year: number; sessionId: string; series: string | null; paper_number: string | null; variant: string | null };

/** The real past paper a link names, or null: a link can only ever open a paper that is in the list. */
export function findOpenPaper<S extends Source>(sources: readonly S[], p: Params): S | null {
  if (!p.year || !p.session) return null;
  return (
    sources.find(
      (s) => String(s.year) === p.year && s.series === p.session && (s.paper_number ?? "") === (p.paper ?? "") && (s.variant ?? "") === (p.variant ?? ""),
    ) ?? null
  );
}

export type PaperRow = { id: string; year: number; series: string; paper_number: string | null; variant: string | null; questions: number; marks: number };

/** Newest year first, then session, papers in order. */
export function groupPapers(rows: readonly PaperRow[]): Array<{ year: number; sessions: Array<{ series: string; papers: PaperRow[] }> }> {
  const years = new Map<number, Map<string, PaperRow[]>>();
  for (const r of rows) {
    const y = years.get(r.year) ?? years.set(r.year, new Map()).get(r.year)!;
    (y.get(r.series) ?? y.set(r.series, []).get(r.series)!).push(r);
  }
  const natural = (a: string | null, b: string | null) => (a ?? "").localeCompare(b ?? "", "en", { numeric: true });
  return [...years]
    .sort((a, b) => b[0] - a[0])
    .map(([year, sessions]) => ({
      year,
      sessions: [...sessions].map(([series, papers]) => ({
        series,
        papers: [...papers].sort((a, b) => natural(a.paper_number, b.paper_number) || natural(a.variant, b.variant)),
      })),
    }));
}
