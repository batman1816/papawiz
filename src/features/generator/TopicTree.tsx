"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Switch, inputCls } from "./ui";
import { computeStates, describeSelection, kidsOf, searchTree, selectAll, toggleNode, type CheckState, type TopicMode, type TreeIndex } from "./tree";

/** A checkbox that can show "some of the children are ticked". */
function Tick({ state, label, onChange, color }: { state: CheckState; label: string; onChange: () => void; color: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "partial";
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={state === "on"}
      aria-label={label}
      aria-checked={state === "partial" ? "mixed" : state === "on"}
      onChange={onChange}
      className="size-5 shrink-0 cursor-pointer"
      style={{ accentColor: color }}
    />
  );
}

/** Short lists are quicker to read than to search. */
const LONG_LIST = 25;

/**
 * The topic tree: chapters start closed and open into topics and subtopics, with a checkbox and a live
 * question count at every level. Nothing ticked means everything. The switch between "use only these" and
 * "use everything except these" shows up once something is ticked, and the search only on long lists.
 */
export function TopicTree({
  index,
  checked,
  onChange,
  mode,
  onMode,
  counts,
}: {
  index: TreeIndex;
  checked: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  mode: TopicMode;
  onMode: (m: TopicMode) => void;
  /** Questions under each node with the other filters applied; null = no other filter, use the syllabus's own counts. */
  counts: ReadonlyMap<string, number> | null;
}) {
  const uid = useId();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const states = useMemo(() => computeStates(index, checked), [index, checked]);
  const found = useMemo(() => searchTree(index, query), [index, query]);
  const color = mode === "include" ? "var(--color-c2)" : "var(--color-c3)";

  const countOf = (id: string) => (counts ? (counts.get(id) ?? 0) : (index.byId.get(id)?.questions ?? 0));
  const any = checked.size > 0;
  const toggleOpen = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const renderTitle = (title: string) => {
    const q = query.trim().toLowerCase();
    const at = q ? title.toLowerCase().indexOf(q) : -1;
    if (at < 0) return title.toLowerCase();
    const t = title.toLowerCase();
    return (
      <>
        {t.slice(0, at)}
        <mark className="rounded bg-[var(--color-c6)]/30 px-0.5 text-white">{t.slice(at, at + q.length)}</mark>
        {t.slice(at + q.length)}
      </>
    );
  };

  const render = (id: string, level: number): React.ReactNode => {
    if (found && !found.visible.has(id)) return null;
    const n = index.byId.get(id)!;
    const kids = kidsOf(index, id);
    const state = states.get(id) ?? "off";
    const expanded = found ? found.open.has(id) || open.has(id) : open.has(id);
    const c = countOf(id);
    const skipped = mode === "exclude" && state !== "off";
    return (
      <li key={id}>
        <div
          className={cn(
            "flex items-center gap-2 rounded-2xl border pl-1 pr-3 transition-colors",
            state === "on" ? (mode === "include" ? "border-[var(--color-c2)] bg-[var(--color-c2)]/10" : "border-[var(--color-c3)]/60 bg-[var(--color-c3)]/[0.07]") : state === "partial" ? "border-white/25" : "border-white/10",
            c === 0 && state === "off" && "opacity-55",
          )}
          style={{ marginLeft: Math.min(level, 5) * 14 }}
        >
          {kids.length > 0 ? (
            <button type="button" aria-expanded={expanded} aria-label={`${expanded ? "hide" : "show"} topics in ${n.title}`} onClick={() => toggleOpen(id)} className="grid size-10 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10">
              <span aria-hidden="true" className={cn("transition-transform", expanded && "rotate-90")}>›</span>
            </button>
          ) : (
            <span className="size-10 shrink-0" aria-hidden="true" />
          )}
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-2.5">
            <Tick state={state} color={color} label={`${mode === "include" ? "use" : "skip"} ${n.title}`} onChange={() => onChange(toggleNode(index, checked, id))} />
            <span className={cn("min-w-0 flex-1 text-[15px] leading-snug", skipped && "line-through decoration-[var(--color-c3)]")}>
              {n.code ? <span className="mr-1.5 font-mono text-xs text-white/55">{n.code}</span> : null}
              {renderTitle(n.title)}
            </span>
          </label>
          <span className={cn("shrink-0 text-[13px] tabular-nums", c > 0 ? "text-white/60" : "text-white/45")} aria-label={`${c} ${c === 1 ? "question" : "questions"}`}>
            {c}
          </span>
        </div>
        {kids.length > 0 && expanded ? <ul className="mt-1.5 space-y-1.5">{kids.map((k) => render(k, level + 1))}</ul> : null}
      </li>
    );
  };

  const long = index.nodes.length > LONG_LIST;
  const hasKids = index.nodes.some((n) => kidsOf(index, n.id).length > 0);
  const small = "min-h-10 rounded-full px-3 text-sm font-semibold text-white/75 underline-offset-4 hover:text-white hover:underline";
  // two short columns on a laptop, so the chapters and the next question fit on one screen
  const roots = found ? index.roots.filter((r) => found.visible.has(r)) : index.roots;
  const half = roots.length >= 6 ? Math.ceil(roots.length / 2) : roots.length;

  return (
    <div>
      {any || mode === "exclude" ? (
        <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Switch
            label="what the ticks do"
            value={mode}
            onChange={onMode}
            options={[
              { id: "include", label: "use only these" },
              { id: "exclude", label: "leave these out" },
            ]}
          />
          {mode === "include" ? <button type="button" onClick={() => onChange(selectAll(index))} className={small}>tick all</button> : null}
          {any ? <button type="button" onClick={() => onChange(new Set())} className={small}>clear</button> : null}
          <p className="w-full text-sm text-white/65" aria-live="polite">your paper will use: {describeSelection(index, checked, mode)}</p>
        </div>
      ) : null}

      {long ? (
        <div className="mb-3 flex items-center gap-2">
          <label htmlFor={`${uid}-q`} className="sr-only">search topics</label>
          <input id={`${uid}-q`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="search topics" autoComplete="off" className={inputCls} />
          {hasKids && !found ? (
            <button type="button" onClick={() => setOpen(open.size > 0 ? new Set() : new Set(index.nodes.filter((n) => kidsOf(index, n.id).length > 0).map((n) => n.id)))} className={cn(small, "hidden shrink-0 sm:block")}>
              {open.size > 0 ? "close all" : "open all"}
            </button>
          ) : null}
        </div>
      ) : null}

      {roots.length === 0 ? (
        <p className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/65">nothing called &ldquo;{query.trim()}&rdquo;. try another word.</p>
      ) : (
        <div className={cn("grid items-start gap-1.5", half < roots.length && "sm:grid-cols-2")}>
          {[roots.slice(0, half), roots.slice(half)].map((column, i) => (column.length > 0 ? <ul key={i} className="min-w-0 space-y-1.5">{column.map((r) => render(r, 0))}</ul> : null))}
        </div>
      )}
    </div>
  );
}
