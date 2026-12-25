"use client";

import { useEffect, useMemo, useState } from "react";
import { listPastPapersAction, type PastPaper } from "./actions";
import { qualLabel } from "@/features/generator/qual-label";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";

export type PickBoard = {
  id: string;
  short: string;
  qualifications: Array<{
    id: string;
    name: string;
    syllabuses: Array<{ id: string; code: string; subject: string; versionId: string; questions: number }>;
  }>;
};
export type MyPaper = { id: string; title: string; marks: number; questions: number; created: string };
export type PickedPaper = { kind: "generated" | "exam"; id: string; title: string };

const chip = "min-h-10 rounded-full border px-4 text-sm font-medium transition-colors";
const on = "border-white bg-white text-black";
const off = "border-white/15 text-white/75 hover:border-white/40";
const seriesLabel = (s: string) => (s ? s.replace(/_/g, "/") : "");

/** "one of my papers" or board > qualification > subject > year > paper. */
export function PaperPicker({ boards, mine, picked, onPick }: { boards: PickBoard[]; mine: MyPaper[]; picked: PickedPaper | null; onPick: (p: PickedPaper) => void }) {
  const [tab, setTab] = useState<"mine" | "past">(mine.length > 0 ? "mine" : "past");
  const live = useMemo(
    () =>
      boards
        .map((b) => ({ ...b, qualifications: b.qualifications.map((q) => ({ ...q, syllabuses: q.syllabuses.filter((s) => s.questions > 0) })).filter((q) => q.syllabuses.length > 0) }))
        .filter((b) => b.qualifications.length > 0),
    [boards],
  );
  const [boardId, setBoardId] = useState(live[0]?.id ?? "");
  const board = live.find((b) => b.id === boardId) ?? live[0];
  const [qualId, setQualId] = useState("");
  const qual = board?.qualifications.find((q) => q.id === qualId) ?? board?.qualifications[0];
  const [syllabusId, setSyllabusId] = useState("");
  const syllabus = qual?.syllabuses.find((s) => s.id === syllabusId);
  const [year, setYear] = useState<number | null>(null);

  const [papers, setPapers] = useState<PastPaper[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!syllabus) return;
    let stale = false;
    setPapers(null);
    setError(null);
    setYear(null);
    listPastPapersAction(syllabus.versionId)
      .then((r) => {
        if (stale) return;
        if (r.ok) setPapers(r.papers);
        else setError(r.error);
      })
      .catch(() => !stale && setError("couldn't load the papers. check your connection and try again."));
    return () => {
      stale = true;
    };
  }, [syllabus]);

  const years = useMemo(() => [...new Set((papers ?? []).map((p) => p.year))].sort((a, b) => b - a), [papers]);
  const shown = (papers ?? []).filter((p) => year === null || p.year === year);

  return (
    <div className="grid gap-5">
      <div role="tablist" aria-label="where is the paper from" className="flex flex-wrap gap-2">
        {(
          [
            ["mine", `one of my papers (${mine.length})`],
            ["past", "a past paper"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn(chip, tab === id ? on : off)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "mine" ? (
        mine.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/20 px-5 py-8 text-center text-sm text-white/60">you haven&apos;t built a paper yet. build one, or pick a past paper.</p>
        ) : (
          <ul className="grid gap-2" aria-label="my papers">
            {mine.map((p) => {
              const sel = picked?.kind === "generated" && picked.id === p.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-pressed={sel}
                    onClick={() => onPick({ kind: "generated", id: p.id, title: p.title })}
                    className={cn("flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors", sel ? "border-[var(--color-c6)] bg-[var(--color-c6)]/10" : "border-white/10 bg-[#0d0d0d] hover:border-white/30")}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-display text-lg font-extrabold lowercase tracking-[-0.03em]">{p.title}</span>
                      <span className="label text-white/45">
                        {p.questions} {p.questions === 1 ? "question" : "questions"} · {p.marks} marks · {p.created}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-[var(--color-c6)]">{sel ? "picked ✓" : "choose"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : live.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/20 px-5 py-8 text-center text-sm text-white/60">no past papers are live yet. they land as the question bank fills up.</p>
      ) : (
        <div className="grid gap-5">
          <fieldset>
            <legend className="label mb-2 text-white/50">board</legend>
            <div className="flex flex-wrap gap-2">
              {live.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={b.id === board?.id}
                  onClick={() => {
                    setBoardId(b.id);
                    setQualId("");
                    setSyllabusId("");
                  }}
                  className={cn(chip, b.id === board?.id ? on : off)}
                >
                  {b.short}
                </button>
              ))}
            </div>
          </fieldset>
          {board && board.qualifications.length > 1 ? (
            <fieldset>
              <legend className="label mb-2 text-white/50">qualification</legend>
              <div className="flex flex-wrap gap-2">
                {board.qualifications.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    aria-pressed={q.id === qual?.id}
                    onClick={() => {
                      setQualId(q.id);
                      setSyllabusId("");
                    }}
                    className={cn(chip, q.id === qual?.id ? on : off)}
                  >
                    {qualLabel(q.name)}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
          {qual ? (
            <div>
              <label htmlFor="check-subject" className="label mb-2 block text-white/50">
                subject
              </label>
              <select
                id="check-subject"
                value={syllabus?.id ?? ""}
                onChange={(e) => setSyllabusId(e.target.value)}
                className="h-12 w-full rounded-full border border-white/15 bg-[#0d0d0d] px-5 text-[15px] text-white focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15 sm:max-w-md"
              >
                <option value="">pick a subject…</option>
                {qual.syllabuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} {s.subject}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {syllabus ? (
            <div aria-live="polite">
              {error ? (
                <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
                  {error}
                </p>
              ) : papers === null ? (
                <p className="flex items-center gap-2 text-sm text-white/55" role="status">
                  <Spinner /> loading papers…
                </p>
              ) : papers.length === 0 ? (
                <p className="text-sm text-white/60">no markable papers for this subject yet. try another one.</p>
              ) : (
                <div className="grid gap-4">
                  <fieldset>
                    <legend className="label mb-2 text-white/50">year</legend>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" aria-pressed={year === null} onClick={() => setYear(null)} className={cn(chip, year === null ? on : off)}>
                        all
                      </button>
                      {years.map((y) => (
                        <button key={y} type="button" aria-pressed={year === y} onClick={() => setYear(y)} className={cn(chip, year === y ? on : off)}>
                          {y}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <ul className="grid gap-2" aria-label="past papers">
                    {shown.map((p) => {
                      const name = `${syllabus.code} ${seriesLabel(p.series)} ${p.year}${p.paper ? ` paper ${p.paper}${p.variant ? ` v${p.variant}` : ""}` : ""}`.replace(/\s+/g, " ").trim();
                      const sel = picked?.kind === "exam" && picked.id === p.id;
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            aria-pressed={sel}
                            onClick={() => onPick({ kind: "exam", id: p.id, title: name })}
                            className={cn("flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors", sel ? "border-[var(--color-c6)] bg-[var(--color-c6)]/10" : "border-white/10 bg-[#0d0d0d] hover:border-white/30")}
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-display text-lg font-extrabold lowercase tracking-[-0.03em]">{name.toLowerCase()}</span>
                              <span className="label text-white/45">
                                {p.questions} questions · {p.marks} marks
                              </span>
                            </span>
                            <span className="shrink-0 text-sm font-semibold text-[var(--color-c6)]">{sel ? "picked ✓" : "choose"}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
