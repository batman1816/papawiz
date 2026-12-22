"use client";

import { useDeferredValue, useId, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { LitePool } from "./estimate";
import { filtersFrom } from "./estimate";
import { haystack, queryPick, sourceLabel, totalMarks, type Diff, type PickRow } from "./pick";
import { ancestorsOf, type TreeIndex } from "./tree";
import { ChipGroup, DIFF_COLORS, Panel, inputCls } from "./ui";

export type PickSource = { year: number; sessionId: string; series: string | null; paper_number: string | null; variant: string | null; questions: number };
export type PickFilterValues = { include: string[]; exclude: string[]; typeIds: string[]; years: number[]; sessions: string[]; papers: string[]; avoidUsed: boolean };

const PAGE = 40;
const DIFFS: Diff[] = ["easy", "medium", "hard"];

/**
 * "Pick questions" (search and filter everything) and "Yearwise" (open one past paper): a list of
 * questions to tick. Ticks are kept in the order they were made and become the paper.
 */
export function PickPanel({
  entry,
  rows,
  pool,
  index,
  typeNames,
  filters,
  sources,
  open = null,
  selected,
  setSelected,
  filterBody,
  status,
}: {
  entry: "pick" | "yearwise";
  rows: PickRow[];
  pool: LitePool | null;
  index: TreeIndex;
  typeNames: ReadonlyMap<string, string>;
  filters: PickFilterValues;
  sources: PickSource[];
  /** Yearwise: the paper chosen before the page opened. */
  open?: PickSource | null;
  selected: string[];
  setSelected: (ids: string[]) => void;
  /** The topic tree and filter chips, tucked into a "narrow it down" section. */
  filterBody: ReactNode;
  status: { kind: "loading" } | { kind: "error"; message: string; retry: () => void } | { kind: "ready" };
}) {
  const uid = useId();
  const [text, setText] = useState("");
  const [diffs, setDiffs] = useState<Diff[]>([]);
  const [shown, setShown] = useState(PAGE);
  const [yearSel, setYearSel] = useState<number | null>(open?.year ?? null);
  const [sessionSel, setSessionSel] = useState<string | null>(open?.sessionId ?? null);
  const [paperSel, setPaperSel] = useState<string | null>(open ? `${open.paper_number ?? ""}|${open.variant ?? ""}` : null);

  const topicTitle = (tag: number) => index.nodes[tag]?.title;
  const hay = useMemo(
    () => {
      const typeName = (i: number) => (pool ? typeNames.get(pool.types[i] ?? "") : undefined);
      return rows.map((r) => haystack(r, { type: typeName, topic: topicTitle }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, pool, typeNames, index],
  );
  const deferredText = useDeferredValue(text);
  const deferredFilters = useDeferredValue(filters);

  const years = useMemo(() => [...new Set(sources.map((s) => s.year))].sort((a, b) => b - a), [sources]);
  const sessionsOfYear = useMemo(() => {
    const m = new Map<string, { id: string; label: string; n: number }>();
    for (const s of sources) if (s.year === yearSel) m.set(s.sessionId, { id: s.sessionId, label: s.series ?? "session", n: (m.get(s.sessionId)?.n ?? 0) + s.questions });
    return [...m.values()];
  }, [sources, yearSel]);
  const papersOfSession = useMemo(
    () => sources.filter((s) => s.year === yearSel && s.sessionId === sessionSel).map((s) => ({ key: `${s.paper_number ?? ""}|${s.variant ?? ""}`, paper: s.paper_number, variant: s.variant, n: s.questions })),
    [sources, yearSel, sessionSel],
  );
  const chosenPaper = papersOfSession.find((p) => p.key === paperSel) ?? null;

  const list = useMemo(() => {
    if (!pool) return [];
    if (entry === "yearwise" && !(yearSel !== null && sessionSel && chosenPaper)) return [];
    return queryPick(rows, pool, hay, {
      filters: filtersFrom(pool, index, deferredFilters),
      difficulties: new Set(diffs),
      text: deferredText,
      source: entry === "yearwise" ? { year: yearSel!, sessionId: sessionSel, paper: chosenPaper!.paper, variant: chosenPaper!.variant } : null,
    });
  }, [entry, pool, rows, hay, index, deferredFilters, diffs, deferredText, yearSel, sessionSel, chosenPaper]);

  const pickedSet = new Set(selected);
  const toggle = (id: string) => setSelected(pickedSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const listIds = list.map((r) => r.id);
  const allOn = list.length > 0 && listIds.every((id) => pickedSet.has(id));
  const addAll = () => setSelected([...selected, ...listIds.filter((id) => !pickedSet.has(id))]);
  const removeAll = () => setSelected(selected.filter((id) => !listIds.includes(id)));

  const pathOf = (tag: number | undefined) => {
    const id = tag === undefined ? undefined : index.nodes[tag]?.id;
    if (!id) return "";
    return [...ancestorsOf(index, id).reverse(), id].map((x) => index.byId.get(x)?.title.toLowerCase() ?? "").join(" › ");
  };

  const shownRows = list.slice(0, shown);
  const resetPaging = () => setShown(PAGE);

  return (
    <Panel
      title={entry === "pick" ? "pick your questions" : "open a past paper"}
      kicker={entry === "pick" ? "search, filter, tick. your paper is exactly what you tick, in the order you tick it." : "choose a year, a session and a paper, then tick the questions you want from it."}
    >
      {status.kind === "loading" ? (
        <p role="status" className="rounded-2xl bg-white/[0.04] px-4 py-6 text-center text-sm text-white/65">loading the question bank…</p>
      ) : status.kind === "error" ? (
        <div role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
          {status.message}{" "}
          <button type="button" onClick={status.retry} className="font-semibold underline underline-offset-2">try again</button>
        </div>
      ) : (
        <div className="grid gap-6">
          {entry === "yearwise" ? (
            <div className="grid gap-5">
              <ChipGroup legend="year" hint="pick one" color="var(--color-c1)" items={years.map((y) => ({ key: String(y), label: String(y) }))} selected={yearSel === null ? [] : [String(yearSel)]} onChange={(v) => { const last = v[v.length - 1]; setYearSel(last ? Number(last) : null); setSessionSel(null); setPaperSel(null); resetPaging(); }} />
              {yearSel !== null ? (
                <ChipGroup legend="session" hint="pick one" color="var(--color-c4)" items={sessionsOfYear.map((s) => ({ key: s.id, label: s.label.toLowerCase(), count: s.n }))} selected={sessionSel ? [sessionSel] : []} onChange={(v) => { setSessionSel(v[v.length - 1] ?? null); setPaperSel(null); resetPaging(); }} />
              ) : null}
              {sessionSel ? (
                <ChipGroup
                  legend="paper"
                  hint="pick one"
                  color="var(--color-c5)"
                  items={papersOfSession.map((p) => ({ key: p.key, label: `paper ${p.paper ?? "?"}${p.variant ? ` · v${p.variant}` : ""}`, count: p.n }))}
                  selected={paperSel ? [paperSel] : []}
                  onChange={(v) => { setPaperSel(v[v.length - 1] ?? null); resetPaging(); }}
                />
              ) : null}
            </div>
          ) : (
            <details className="group rounded-2xl border border-white/10 px-4 py-3">
              <summary className="label flex cursor-pointer items-center justify-between text-white/70">
                narrow it down: topics, years, types <span aria-hidden="true" className="transition-transform group-open:rotate-45">+</span>
              </summary>
              <div className="mt-5 grid gap-6">{filterBody}</div>
            </details>
          )}

          {entry === "pick" || chosenPaper ? (
            <div className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <label htmlFor={`${uid}-s`} className="sr-only">search questions</label>
                  <input id={`${uid}-s`} type="search" value={text} onChange={(e) => { setText(e.target.value); resetPaging(); }} placeholder="search: 2023 may/jun, q4, fractions, hard…" autoComplete="off" className={inputCls} />
                </div>
                <div role="group" aria-label="difficulty" className="flex gap-1.5 self-center">
                  {DIFFS.map((d) => (
                    <button key={d} type="button" aria-pressed={diffs.includes(d)} onClick={() => { setDiffs(diffs.includes(d) ? diffs.filter((x) => x !== d) : [...diffs, d]); resetPaging(); }} className={cn("rounded-full border px-3 py-2 text-sm transition-colors", diffs.includes(d) ? "text-white" : "border-white/15 text-white/65 hover:border-white/40")} style={diffs.includes(d) ? { borderColor: DIFF_COLORS[d], background: `color-mix(in srgb, ${DIFF_COLORS[d]} 18%, transparent)` } : undefined}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="label text-white/60" aria-live="polite">
                  {list.length.toLocaleString("en-IN")} {list.length === 1 ? "question" : "questions"} · {selected.length} picked ({totalMarks(rows, selected)} marks)
                </p>
                {list.length > 0 ? (
                  <button type="button" onClick={allOn ? removeAll : addAll} className="label rounded-full border border-white/15 px-3 py-2 text-white/75 hover:border-white/40">
                    {allOn ? `untick these ${list.length}` : `tick all ${list.length}`}
                  </button>
                ) : null}
              </div>

              {list.length === 0 ? (
                <p className="rounded-2xl bg-white/[0.04] px-4 py-6 text-center text-sm text-white/65">nothing matches. loosen the search or the filters.</p>
              ) : (
                <ul className="space-y-1.5">
                  {shownRows.map((r) => {
                    const on = pickedSet.has(r.id);
                    const typeName = pool ? typeNames.get(pool.types[r.type] ?? "") : undefined;
                    const label = `question ${r.number ?? "?"}, ${sourceLabel(r)}, ${r.marks} ${r.marks === 1 ? "mark" : "marks"}, ${r.difficulty}`;
                    return (
                      <li key={r.id}>
                        <label className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border px-3 py-3 transition-colors", on ? "border-[var(--color-c2)] bg-[var(--color-c2)]/10" : "border-white/10 hover:border-white/25")}>
                          <input type="checkbox" checked={on} onChange={() => toggle(r.id)} aria-label={`add ${label}`} className="mt-1 size-5 shrink-0 accent-[var(--color-c2)]" />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-display text-lg font-extrabold leading-none tracking-[-0.03em]">q{r.number ?? "?"}</span>
                              <span className="text-sm text-white/65">{sourceLabel(r)}</span>
                            </span>
                            <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="rounded-full bg-white/10 px-2 py-0.5 font-semibold">{r.marks} {r.marks === 1 ? "mark" : "marks"}</span>
                              <span className="rounded-full px-2 py-0.5 font-semibold text-black" style={{ background: DIFF_COLORS[r.difficulty] }}>{r.difficulty}</span>
                              {typeName ? <span className="rounded-full bg-white/10 px-2 py-0.5">{typeName.toLowerCase()}</span> : null}
                              {r.used ? <span className="rounded-full border border-white/20 px-2 py-0.5 text-white/55">used before</span> : null}
                            </span>
                            {r.tags.length > 0 ? <span className="mt-1.5 block truncate text-xs text-white/45">{pathOf(r.tags[0])}</span> : null}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
              {list.length > shown ? (
                <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mx-auto rounded-full border border-white/20 px-5 py-2.5 text-sm font-semibold hover:bg-white/10">
                  show {Math.min(PAGE, list.length - shown)} more
                </button>
              ) : null}
            </div>
          ) : entry === "yearwise" && yearSel === null ? (
            <p className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/65">start with a year{years.length === 0 ? " (none yet, the bank is still filling up)" : ""}.</p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}
