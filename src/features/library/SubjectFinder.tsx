"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { matchSubjects, shortLevel, type SubjectItem } from "./merge";

/** Search box, level buttons and the subjects. Everything is already on the page, so it answers as you type. */
export function SubjectFinder({ subjects, initialQuery = "" }: { subjects: SubjectItem[]; initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [level, setLevel] = useState<string | null>(null);
  const levels = useMemo(() => [...new Map(subjects.map((s) => [s.qualId, s.qual])).entries()], [subjects]);
  const shown = useMemo(() => matchSubjects(subjects, query).filter((s) => !level || s.qualId === level), [subjects, query, level]);
  const groups = levels.map(([id, name]) => ({ id, name, items: shown.filter((s) => s.qualId === id) })).filter((g) => g.items.length > 0);

  return (
    <div>
      <div className="relative max-w-2xl">
        <svg viewBox="0 0 20 20" className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-white/50" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="9" cy="9" r="6" />
          <path d="m14 14 4 4" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search subjects by name or code"
          placeholder="search: maths, physics, 0580…"
          autoComplete="off"
          className="h-14 w-full rounded-full border border-white/20 bg-[#0d0d0d] pl-13 pr-5 text-lg text-white placeholder:text-white/45 focus:border-c1 focus:outline-none focus-visible:ring-2 focus-visible:ring-c1/50"
        />
      </div>
      <div role="group" aria-label="Level" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {[[null, "all levels"] as const, ...levels].map(([id, name]) => (
          <button
            key={id ?? "all"}
            type="button"
            aria-pressed={level === id}
            onClick={() => setLevel(id)}
            className={cn("h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors", level === id ? "border-white bg-white text-black" : "border-white/15 text-white/75 hover:bg-white/10")}
          >
            {shortLevel(name)}
          </button>
        ))}
      </div>
      <p role="status" className="sr-only">{shown.length} {shown.length === 1 ? "subject" : "subjects"}</p>
      {groups.length === 0 ? (
        <div className="mt-8 rounded-2xl bg-white/[0.04] px-5 py-8 text-center text-white/70">
          <p>no subject matches &ldquo;{query}&rdquo;.</p>
          <button type="button" onClick={() => { setQuery(""); setLevel(null); }} className="mt-3 h-11 rounded-full bg-white px-5 text-sm font-semibold text-black">show all subjects</button>
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {groups.map((g) => (
            <section key={g.id} aria-labelledby={`q${g.id}`}>
              <h2 id={`q${g.id}`} className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">{shortLevel(g.name)}</h2>
              <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {g.items.map((s) => (
                  <li key={s.id}>
                    <Link href={`/past-papers/${s.code}`} prefetch={false} className="group flex h-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0d0d0d] px-4 py-3.5 transition-colors hover:border-c1 focus-visible:border-c1">
                      <span className="min-w-0">
                        <span className="block font-display text-lg font-extrabold lowercase leading-tight tracking-[-0.02em]">{s.subject}</span>
                        <span className="mt-0.5 block text-sm text-white/60">{s.code}</span>
                      </span>
                      <span aria-hidden="true" className="text-white/40 transition-transform group-hover:translate-x-1 group-hover:text-c1">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
