"use client";

import Link from "next/link";
import { useState } from "react";
import { openPaperHref } from "@/features/generator/open-paper";
import { cn } from "@/lib/cn";
import { paperName, sessionName, type LibraryFile, type YearEntry } from "./merge";
import { KIND_LABEL } from "./parse-name";

const pill = "inline-flex h-11 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors";

/** Year buttons, then that year's papers. One year at a time keeps the page short. */
export function PaperBrowser({ code, syllabusId, years, initialYear }: { code: string; syllabusId: string; years: YearEntry[]; initialYear: number }) {
  const [year, setYear] = useState(initialYear);
  const current = years.find((y) => y.year === year) ?? years[0];
  if (!current) return <p role="status" className="rounded-2xl bg-white/[0.04] px-5 py-8 text-center text-white/70">no papers here yet.</p>;

  function choose(y: number) {
    setYear(y);
    // Keeps the year in the address, so back, refresh and shared links return to it.
    window.history.replaceState(null, "", `?year=${y}`);
  }

  return (
    <div>
      <div role="group" aria-label="Year" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {years.map((y) => (
          <button key={y.year} type="button" aria-pressed={y.year === current.year} onClick={() => choose(y.year)} className={cn("h-12 shrink-0 rounded-full border px-5 font-display text-lg font-extrabold tabular-nums transition-colors", y.year === current.year ? "border-c1 bg-c1 text-black" : "border-white/15 text-white/80 hover:bg-white/10")}>
            {y.year}
          </button>
        ))}
      </div>
      <div className="mt-8 space-y-9">
        {current.sessions.map((s) => (
          <section key={s.series} aria-labelledby={`s-${current.year}-${s.series}`}>
            <h2 id={`s-${current.year}-${s.series}`} className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">
              {sessionName(s.series)} {current.year}
            </h2>
            <ul className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#0d0d0d]">
              {s.papers.map((p) => {
                const name = paperName(code, p.paper, p.variant);
                return (
                  <li key={p.key} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div>
                      <h3 className="text-lg font-bold">{name}</h3>
                      <p className="text-sm text-white/60">{p.bank ? `${p.bank.questions} questions · ${p.bank.marks} marks` : "original PDF"}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {p.files.map((f) => <FileLink key={f.id} file={f} context={`${name}, ${sessionName(s.series)} ${current.year}`} />)}
                      {p.bank ? (
                        <Link prefetch={false} href={openPaperHref(syllabusId, { year: current.year, series: s.series, paper: p.paper, variant: p.variant })} aria-label={`practise ${name}, ${sessionName(s.series)} ${current.year}`} className={cn(pill, "bg-white text-black hover:bg-c1")}>
                          practise or print
                        </Link>
                      ) : null}
                    </div>
                  </li>
                );
              })}
              {s.extras.length > 0 ? (
                <li className="flex flex-wrap items-center gap-2 px-4 py-4 sm:px-5">
                  <span className="mr-2 text-sm text-white/60">also for this session</span>
                  {s.extras.map((f) => <FileLink key={f.id} file={f} context={`${sessionName(s.series)} ${current.year}`} />)}
                </li>
              ) : null}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function FileLink({ file, context }: { file: LibraryFile; context: string }) {
  return (
    <Link prefetch={false} href={`/past-papers/file/${file.id}`} aria-label={`${KIND_LABEL[file.kind]}, ${context}`} className={cn(pill, "border border-white/20 text-white/90 hover:bg-white/10")}>
      {KIND_LABEL[file.kind]}
    </Link>
  );
}
