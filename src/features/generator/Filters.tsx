"use client";

import { TopicTree } from "./TopicTree";
import { ChipGroup } from "./ui";
import type { BuilderState } from "./useBuilder";

export function Topics({ b }: { b: BuilderState }) {
  if (!b.topicsUsable) return <p className="text-[15px] text-white/65">topics for this subject aren&apos;t sorted yet, so your paper can use every question. no stress.</p>;
  return (
    <TopicTree
      index={b.index}
      checked={b.checked}
      onChange={b.setChecked}
      mode={b.topicMode}
      onMode={b.setTopicMode}
      counts={b.nodeCounts}
    />
  );
}

/** Question types, years, sessions, papers and "avoid used": the same in both ways of making a paper. */
export function Filters({ b }: { b: BuilderState }) {
  const { typeIds, years, sessions, papers, avoidUsed } = b.filters;
  return (
    <>
      {b.types.length > 1 ? <ChipGroup legend="question types" hint="none picked = any type" items={b.types.map((t) => ({ key: t.id, label: t.name.toLowerCase(), count: t.questions }))} selected={typeIds} onChange={b.setTypeIds} color="var(--color-c5)" /> : null}
      {b.yearList.length > 1 ? <ChipGroup legend="years" hint="none picked = every year" items={b.yearList.map(([y, n]) => ({ key: String(y), label: String(y), count: n }))} selected={years.map(String)} onChange={(v) => b.setYears(v.map(Number))} color="var(--color-c1)" /> : null}
      {b.sessionList.length > 1 ? <ChipGroup legend="sessions" hint="none picked = every session" items={b.sessionList.map((s) => ({ key: s.label, label: s.label.toLowerCase(), count: s.n }))} selected={sessions} onChange={b.setSessions} color="var(--color-c2)" /> : null}
      {b.paperList.length > 1 ? <ChipGroup legend="papers" hint="none picked = every paper" items={b.paperList.map(([p, n]) => ({ key: p, label: /^\d+$/.test(p) ? `paper ${p}` : p, count: n }))} selected={papers} onChange={b.setPapers} color="var(--color-c4)" /> : null}
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-white/[0.05] p-4">
        <input type="checkbox" checked={avoidUsed} onChange={(e) => b.setAvoidUsed(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-c6)]" />
        <span>
          <span className="block font-semibold">avoid questions i&apos;ve used</span>
          <span className="block text-sm text-white/60">{b.pool.used > 0 ? `skips the ${b.pool.used} you've already downloaded.` : "you haven't downloaded any of these yet, so there is nothing to skip."}</span>
        </span>
      </label>
    </>
  );
}
