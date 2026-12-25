"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { searchSubjects, subjectGroups, type PickerBoard, type PickerSyllabus } from "./subjects";

/** Pick a subject: type its name or code, or choose the board and level. Pressing a subject opens the builder for it. */
export function SyllabusPicker({ boards, initialGroup, kind = "exam" }: { boards: PickerBoard[]; initialGroup?: string; kind?: "exam" | "worksheet" }) {
  const groups = useMemo(() => subjectGroups(boards), [boards]);
  const [groupId, setGroupId] = useState(initialGroup ?? "");
  const [query, setQuery] = useState("");
  const group = groups.find((g) => g.id === groupId) ?? groups[0];
  const searching = query.trim() !== "";
  const hits = useMemo(() => searchSubjects(groups, query), [groups, query]);

  if (!group) {
    return (
      <div role="alert" className="rounded-3xl border border-dashed border-white/20 px-6 py-14 text-center">
        <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">can&apos;t load the subjects</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-white/65">the database didn&apos;t answer. refresh in a moment.</p>
      </div>
    );
  }

  const card = (s: PickerSyllabus, where?: string) => (
    <li key={s.id}>
      {s.questions > 0 ? (
        <Link
          href={`/generate?syllabus=${s.id}${kind === "worksheet" ? "&kind=worksheet" : ""}`}
          className="flex h-full min-h-20 flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-[#0d0d0d] p-4 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-c2"
        >
          <span className="font-display text-xl font-extrabold lowercase leading-tight tracking-[-0.03em]">{s.subject}</span>
          <span className="text-sm text-white/60">{s.code}{where ? ` · ${where}` : ""} · {s.questions.toLocaleString("en-IN")} questions</span>
        </Link>
      ) : (
        <div className="flex h-full min-h-20 flex-col justify-between gap-2 rounded-2xl border border-dashed border-white/15 p-4 text-white/60">
          <span className="font-display text-xl font-extrabold lowercase leading-tight tracking-[-0.03em]">{s.subject}</span>
          <span className="text-sm">{s.code}{where ? ` · ${where}` : ""} · not ready yet</span>
        </div>
      )}
    </li>
  );
  const grid = "mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div>
      <label htmlFor="syllabus-search" className="sr-only">search for a subject by name or code</label>
      <input
        id="syllabus-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="subject or code, e.g. physics or 0580"
        autoComplete="off"
        className="h-14 w-full rounded-full border border-white/20 bg-white/[0.06] px-6 text-base text-white placeholder:text-white/55 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15"
      />

      <div role="group" aria-label="board and level" className="mt-4 flex flex-wrap gap-2">
        {groups.map((g) => {
          const on = !searching && g.id === group.id;
          return (
            <button
              key={g.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setGroupId(g.id);
                setQuery("");
              }}
              className={cn("min-h-11 rounded-full border px-4 py-2 text-sm font-semibold transition-colors", on ? "border-white bg-white text-black" : "border-white/20 text-white/80 hover:border-white/45")}
            >
              {g.label}
            </button>
          );
        })}
      </div>

      <p role="status" className="sr-only">{searching ? `${hits.length} ${hits.length === 1 ? "subject" : "subjects"} found` : ""}</p>
      {searching ? (
        hits.length === 0 ? (
          <p className="mt-6 text-[15px] text-white/65">nothing matches &ldquo;{query.trim()}&rdquo;. try the code from your syllabus, like 0625.</p>
        ) : (
          <ul className={grid}>{hits.map((s) => card(s, s.group))}</ul>
        )
      ) : (
        <>
          <ul className={grid}>{group.ready.map((s) => card(s))}</ul>
          {group.waiting.length > 0 ? <p className="mt-5 text-sm text-white/60">not ready yet: {group.waiting.map((s) => `${s.subject.toLowerCase()} (${s.code})`).join(", ")}.</p> : null}
        </>
      )}
    </div>
  );
}
