"use client";

import { useDeferredValue, useId, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { LitePool } from "./estimate";
import { filtersFrom } from "./estimate";
import { haystack, queryPick, sourceLabel, type Diff, type PickRow } from "./pick";
import { ancestorsOf, type TreeIndex } from "./tree";
import type { BuilderSource } from "./types";
import { DIFF_COLORS, Panel, inputCls } from "./ui";

export type PickFilterValues = { include: string[]; exclude: string[]; typeIds: string[]; years: number[]; sessions: string[]; papers: string[]; avoidUsed: boolean };

const PAGE = 40;
/** An opened past paper shows all of itself: the topic and year filters belong to the other tab. */
const NO_PICKS: PickFilterValues = { include: [], exclude: [], typeIds: [], years: [], sessions: [], papers: [], avoidUsed: false };
const DIFFS: Diff[] = ["easy", "medium", "hard"];

/**
 * A list of questions to tick: every question of the subject (search and filter), or the questions of one
 * opened past paper. Ticks are kept in the order they were made and become the paper.
 */
export function PickPanel({
  source,
  rows,
  pool,
  index,
  typeNames,
  filters,
  selected,
  setSelected,
  filterBody,
  onAddMore,
  status,
}: {
  /** The past paper a link opened, or null for the whole subject. */
  source: BuilderSource | null;
  rows: PickRow[];
  pool: LitePool | null;
  index: TreeIndex;
  typeNames: ReadonlyMap<string, string>;
  filters: PickFilterValues;
  selected: string[];
  setSelected: (ids: string[]) => void;
  /** The topic tree and filter chips, tucked into a "narrow it down" section. */
  filterBody: ReactNode;
  /** Opened past paper: go on to the whole subject, keeping the ticks. */
  onAddMore: () => void;
  status: { kind: "loading" } | { kind: "error"; message: string; retry: () => void } | { kind: "ready" };
}) {
  const uid = useId();
  const [text, setText] = useState("");
  const [diffs, setDiffs] = useState<Diff[]>([]);
  const [shown, setShown] = useState(PAGE);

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
  const deferredFilters = useDeferredValue(source ? NO_PICKS : filters);

  const list = useMemo(() => {
    if (!pool) return [];
    return queryPick(rows, pool, hay, {
      filters: filtersFrom(pool, index, deferredFilters),
      difficulties: new Set(diffs),
      text: deferredText,
      source: source ? { year: source.year, sessionId: source.sessionId, paper: source.paper_number, variant: source.variant } : null,
    });
  }, [source, pool, rows, hay, index, deferredFilters, diffs, deferredText]);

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
      title={source ? "questions in this paper" : "tick the questions you want"}
      kicker={
        source ? (
          <>
            all of them are ticked, so you can press make my paper now. untick any you don&apos;t want, or{" "}
            <button type="button" onClick={onAddMore} className="min-h-10 font-semibold text-c6 underline underline-offset-4">add questions from other papers</button>.
          </>
        ) : (
          "your paper has exactly what you tick, in the order you tick it."
        )
      }
    >
      {status.kind === "loading" ? (
        <p role="status" className="rounded-2xl bg-white/[0.04] px-4 py-6 text-center text-sm text-white/65">loading the questions…</p>
      ) : status.kind === "error" ? (
        <div role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
          {status.message}{" "}
          <button type="button" onClick={status.retry} className="font-semibold underline underline-offset-2">try again</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6">
          {source ? null : (
            <details className="group rounded-2xl border border-white/10">
              <summary className="flex min-h-12 list-none items-center justify-between px-4 py-3 text-[15px] font-semibold">
                narrow it down: topics, years, question types <span aria-hidden="true" className="text-xl transition-transform group-open:rotate-45">+</span>
              </summary>
              <div className="grid gap-7 px-4 pb-5 pt-2">{filterBody}</div>
            </details>
          )}

            <div className="grid grid-cols-1 gap-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <div>
                  <label htmlFor={`${uid}-s`} className="sr-only">search questions</label>
                  <input id={`${uid}-s`} type="search" value={text} onChange={(e) => { setText(e.target.value); resetPaging(); }} placeholder={source ? "search, e.g. q4 or fractions" : "search, e.g. 2023 may/jun or fractions"} autoComplete="off" className={inputCls} />
                </div>
                <div role="group" aria-label="difficulty" className="flex gap-1.5 self-center">
                  {DIFFS.map((d) => (
                    <button key={d} type="button" aria-pressed={diffs.includes(d)} onClick={() => { setDiffs(diffs.includes(d) ? diffs.filter((x) => x !== d) : [...diffs, d]); resetPaging(); }} className={cn("min-h-10 rounded-full border px-3.5 py-2 text-sm transition-colors", diffs.includes(d) ? "text-white" : "border-white/15 text-white/65 hover:border-white/40")} style={diffs.includes(d) ? { borderColor: DIFF_COLORS[d], background: `color-mix(in srgb, ${DIFF_COLORS[d]} 18%, transparent)` } : undefined}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-white/65" aria-live="polite">
                  {list.length.toLocaleString("en-IN")} {list.length === 1 ? "question" : "questions"}
                </p>
                {list.length > 0 ? (
                  <button type="button" onClick={allOn ? removeAll : addAll} className="min-h-10 rounded-full border border-white/15 px-4 py-2 text-sm font-semibold text-white/80 hover:border-white/40">
                    {allOn ? `untick these ${list.length}` : `tick all ${list.length}`}
                  </button>
                ) : null}
              </div>

              {list.length === 0 ? (
                <p className="rounded-2xl bg-white/[0.04] px-4 py-6 text-center text-sm text-white/65">nothing matches. try another word or fewer filters.</p>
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
                              {r.used ? <span className="rounded-full border border-white/20 px-2 py-0.5 text-white/65">used before</span> : null}
                            </span>
                            {r.tags.length > 0 ? <span className="mt-1.5 block truncate text-xs text-white/60">{pathOf(r.tags[0])}</span> : null}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
              {list.length > shown ? (
                <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mx-auto min-h-11 rounded-full border border-white/20 px-5 py-2.5 text-sm font-semibold hover:bg-white/10">
                  show {Math.min(PAGE, list.length - shown)} more
                </button>
              ) : null}
            </div>
        </div>
      )}
    </Panel>
  );
}
