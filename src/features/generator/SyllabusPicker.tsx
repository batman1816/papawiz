"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { qualLabel } from "./qual-label";

export type PickerSyllabus = { id: string; code: string; subject: string; questions: number; years: number[] };
export type PickerQualification = { id: string; name: string; syllabuses: PickerSyllabus[] };
export type PickerBoard = { id: string; name: string; short: string; qualifications: PickerQualification[] };

const liveIn = (qq: PickerQualification) => qq.syllabuses.filter((s) => s.questions > 0).length;
/** Qualifications that already have questions come first, so a board never opens on an empty tab. */
const byLive = (quals: PickerQualification[]) => [...quals].sort((a, b) => Number(liveIn(b) > 0) - Number(liveIn(a) > 0));

const BOARD_COLORS = ["var(--color-c5)", "var(--color-c4)", "var(--color-c2)", "var(--color-c1)"];

/** Step 1: board -> qualification -> syllabus. Picking a syllabus opens the builder for it. */
export function SyllabusPicker({ boards, initial, kind = "exam" }: { kind?: "exam" | "worksheet"; boards: PickerBoard[]; initial?: { boardId: string; qualificationId: string; syllabusId: string } }) {
  const [boardId, setBoardId] = useState(initial?.boardId ?? boards[0]?.id ?? "");
  const board = boards.find((b) => b.id === boardId) ?? boards[0];
  const quals = useMemo(() => byLive(board?.qualifications ?? []), [board]);
  const [qualId, setQualId] = useState(initial?.qualificationId ?? quals[0]?.id ?? "");
  const qual = quals.find((q) => q.id === qualId) ?? quals[0];
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const list = useMemo(() => {
    if (!q) return (qual?.syllabuses ?? []).map((s) => ({ ...s, where: null as string | null }));
    // Searching looks everywhere, so "physics" finds every board.
    return boards.flatMap((b) =>
      b.qualifications.flatMap((qq) =>
        qq.syllabuses
          .filter((s) => s.code.toLowerCase().includes(q) || s.subject.toLowerCase().includes(q))
          .map((s) => ({ ...s, where: qq.name })),
      ),
    );
  }, [q, qual, boards]);

  const sorted = [...list].sort((a, b) => Number(b.questions > 0) - Number(a.questions > 0) || a.subject.localeCompare(b.subject));

  if (boards.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-white/20 px-6 py-14 text-center">
        <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">can&apos;t load the syllabus list</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-white/60">the database didn&apos;t answer. refresh in a moment.</p>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <fieldset>
        <legend className="label mb-3 text-white/50">board</legend>
        <div className="grid grid-cols-2 gap-3 sm:flex">
          {boards.map((b, i) => {
            const on = b.id === board?.id;
            const live = b.qualifications.reduce((a, qq) => a + qq.syllabuses.filter((s) => s.questions > 0).length, 0);
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setBoardId(b.id);
                  setQualId(byLive(b.qualifications)[0]?.id ?? "");
                  setQuery("");
                }}
                className={cn(
                  "flex min-w-0 flex-col items-start rounded-3xl border px-5 py-4 text-left transition-colors sm:min-w-[200px]",
                  on ? "border-transparent text-black" : "border-white/10 bg-[#0d0d0d] text-white hover:border-white/30",
                )}
                style={on ? { background: BOARD_COLORS[i % BOARD_COLORS.length] } : undefined}
              >
                <span className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">{b.short}</span>
                <span className={cn("label mt-1", on ? "text-black/60" : "text-white/45")}>{live > 0 ? `${live} live` : "filling up"}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {board && quals.length > 1 ? (
        <fieldset>
          <legend className="label mb-3 text-white/50">qualification</legend>
          <div className="flex flex-wrap gap-2">
            {quals.map((qq) => {
              const on = qq.id === qual?.id && !q;
              return (
                <button
                  key={qq.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setQualId(qq.id);
                    setQuery("");
                  }}
                  className={cn(
                    "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                    on ? "border-white bg-white text-black" : "border-white/15 text-white/75 hover:border-white/40",
                  )}
                >
                  {qualLabel(qq.name)}
                  {liveIn(qq) === 0 ? <span className="ml-2 text-xs opacity-60">soon</span> : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div>
        <label htmlFor="syllabus-search" className="label mb-3 block text-white/50">
          syllabus
        </label>
        <input
          id="syllabus-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="search a code or subject, e.g. 0580 or physics"
          className="h-12 w-full rounded-full border border-white/15 bg-white/[0.04] px-5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15"
        />
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-live="polite">
          {sorted.length === 0 ? <li className="text-sm text-white/55">nothing matches &ldquo;{query}&rdquo;. try a code like 0625.</li> : null}
          {sorted.map((s) => {
            const live = s.questions > 0;
            const highlighted = initial?.syllabusId === s.id;
            const inner = (
              <>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-sm text-white/55">{s.code}</span>
                  {live ? (
                    <span className="label text-[var(--color-c2)]">{s.questions.toLocaleString("en-IN")} qs</span>
                  ) : (
                    <span className="label text-white/35">dropping soon</span>
                  )}
                </span>
                <span className="mt-2 block font-display text-xl font-extrabold lowercase leading-tight tracking-[-0.03em]">{s.subject}</span>
                {s.where ? <span className="mt-1 block text-xs text-white/45">{s.where}</span> : null}
                {live && s.years.length > 0 ? (
                  <span className="mt-1 block text-xs text-white/45">
                    {s.years[0] === s.years[s.years.length - 1] ? s.years[0] : `${s.years[0]}–${s.years[s.years.length - 1]}`}
                  </span>
                ) : !live ? (
                  <span className="mt-1 block text-xs text-white/40">questions dropping soon</span>
                ) : null}
              </>
            );
            return (
              <li key={s.id}>
                {live ? (
                  <Link
                    href={`/generate?syllabus=${s.id}${kind === "worksheet" ? "&kind=worksheet" : ""}`}
                    className="block h-full rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-[var(--color-c6)]"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div
                    aria-disabled="true"
                    className={cn(
                      "h-full rounded-3xl border border-dashed p-5 text-white/55",
                      highlighted ? "border-[var(--color-c1)]" : "border-white/10",
                    )}
                  >
                    {inner}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
