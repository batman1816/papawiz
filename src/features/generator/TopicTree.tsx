"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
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

/**
 * The topic tree: chapters open into topics and subtopics, a checkbox at every level, a live
 * question count on every node, search, select all / clear, and "only these" or "everything except".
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
            "flex items-center gap-2 rounded-2xl border px-2 py-1.5 transition-colors",
            state === "on" ? (mode === "include" ? "border-[var(--color-c2)] bg-[var(--color-c2)]/10" : "border-[var(--color-c3)]/60 bg-[var(--color-c3)]/[0.07]") : state === "partial" ? "border-white/25" : "border-white/10",
            c === 0 && state === "off" && "opacity-55",
          )}
          style={{ marginLeft: Math.min(level, 5) * 14 }}
        >
          {kids.length > 0 ? (
            <button type="button" aria-expanded={expanded} aria-label={`${expanded ? "hide" : "show"} topics in ${n.title}`} onClick={() => toggleOpen(id)} className="grid size-9 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10">
              <span aria-hidden="true" className={cn("transition-transform", expanded && "rotate-90")}>›</span>
            </button>
          ) : (
            <span className="size-9 shrink-0" aria-hidden="true" />
          )}
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1.5">
            <Tick state={state} color={color} label={`${mode === "include" ? "use" : "skip"} ${n.title}`} onChange={() => onChange(toggleNode(index, checked, id))} />
            <span className={cn("min-w-0 flex-1 text-[15px] leading-snug", skipped && "line-through decoration-[var(--color-c3)]")}>
              {n.code ? <span className="mr-1.5 font-mono text-xs text-white/40">{n.code}</span> : null}
              {renderTitle(n.title)}
            </span>
          </label>
          <span className={cn("label shrink-0 pr-1.5 tabular-nums", c > 0 ? "text-white/55" : "text-white/25")} aria-label={`${c} ${c === 1 ? "question" : "questions"}`}>
            {c}
          </span>
        </div>
        {kids.length > 0 && expanded ? <ul className="mt-1.5 space-y-1.5">{kids.map((k) => render(k, level + 1))}</ul> : null}
      </li>
    );
  };

  const modes: Array<{ id: TopicMode; label: string }> = [
    { id: "include", label: "only these" },
    { id: "exclude", label: "everything except these" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="how ticks work" className="flex rounded-full bg-white/5 p-1">
          {modes.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => onMode(m.id)} className={cn("rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors", mode === m.id ? "bg-white text-black" : "text-white/70 hover:text-white")}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          {mode === "include" ? (
            <button type="button" onClick={() => onChange(selectAll(index))} className="label rounded-full border border-white/15 px-3 py-2 text-white/75 hover:border-white/40">select all</button>
          ) : null}
          <button type="button" onClick={() => onChange(new Set())} disabled={!any} className="label rounded-full border border-white/15 px-3 py-2 text-white/75 hover:border-white/40 disabled:opacity-35">clear</button>
          <button type="button" onClick={() => setOpen(open.size > 0 ? new Set() : new Set(index.nodes.filter((n) => kidsOf(index, n.id).length > 0).map((n) => n.id)))} className="label hidden rounded-full border border-white/15 px-3 py-2 text-white/75 hover:border-white/40 sm:block">
            {open.size > 0 ? "collapse all" : "expand all"}
          </button>
        </div>
      </div>

      <div className="mt-3">
        <label htmlFor={`${uid}-q`} className="sr-only">search topics</label>
        <input id={`${uid}-q`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="search topics…" autoComplete="off" className="h-11 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15" />
      </div>

      <p className="label mt-3 text-white/60" aria-live="polite">
        {mode === "include" ? "using" : "skipping"}: {describeSelection(index, checked, mode)}
      </p>

      {found && found.visible.size === 0 ? (
        <p className="mt-4 rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/65">nothing called “{query.trim()}”. try another word.</p>
      ) : (
        <ul className="mt-3 space-y-1.5">{index.roots.map((r) => render(r, 0))}</ul>
      )}
    </div>
  );
}
