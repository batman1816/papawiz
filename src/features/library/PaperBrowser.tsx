"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/features/viewer/icons";
import { cn } from "@/lib/cn";
import { paperKey, paperName, sessionName, type LibraryFile, type PaperEntry, type YearEntry } from "./merge";
import { KIND_LABEL } from "./parse-name";

const pill = "inline-flex h-11 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors";

type Props = {
  code: string;
  years: YearEntry[];
  initialYear: number;
  /** Paper keys this student ticked and saved. */
  done: string[];
  saved: string[];
};

/** Year buttons, then that year's papers. Each one opens the original PDF, nothing else. One year at a time keeps the page short. */
export function PaperBrowser({ code, years, initialYear, done, saved }: Props) {
  const [year, setYear] = useState(initialYear);
  const current = years.find((y) => y.year === year) ?? years[0];
  if (!current) return <p role="status" className="rounded-2xl bg-white/[0.04] px-5 py-8 text-center text-white/70">no papers here yet.</p>;

  function choose(y: number) {
    setYear(y);
    // Keeps the year in the address, so back, refresh and shared links return to it.
    window.history.replaceState(null, "", `?year=${y}`);
  }

  const keyOf = (y: number, series: string, p: PaperEntry) => (p.paper ? paperKey(code, y, series, p.paper, p.variant) : "");
  const savedPapers = years.flatMap((y) => y.sessions.flatMap((s) => s.papers.filter((p) => saved.includes(keyOf(y.year, s.series, p))).map((p) => ({ ...p, year: y.year, series: s.series }))));

  return (
    <div>
      {savedPapers.length > 0 ? (
        <section aria-labelledby="saved-title" className="mb-8">
          <h2 id="saved-title" className="flex items-center gap-2 text-sm font-semibold text-white/70"><Icon name="bookmarkOn" className="size-4" />saved for later</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {savedPapers.map((p) => (
              <li key={keyOf(p.year, p.series, p)}>
                <Link prefetch={false} href={`/past-papers/file/${p.files[0]!.id}`} className={cn(pill, "border border-white/20 text-white/90 hover:bg-white/10")}>
                  {paperName(code, p.paper, p.variant)}, {p.series} {p.year}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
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
                    <h3 className="flex items-center gap-2 text-lg font-bold">
                      {name}
                      {done.includes(keyOf(current.year, s.series, p)) ? <span title="done" className="[--tick:#000]"><Icon name="doneOn" className="size-5" /><span className="sr-only">done</span></span> : null}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {p.files.map((f) => <FileLink key={f.id} file={f} context={`${name}, ${sessionName(s.series)} ${current.year}`} />)}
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
    <Link prefetch={false} href={`/past-papers/file/${file.id}`} aria-label={`${KIND_LABEL[file.kind]}, ${context}`} className={cn(pill, file.kind === "question_paper" ? "bg-white text-black hover:bg-white/85" : "border border-white/20 text-white/90 hover:bg-white/10")}>
      {KIND_LABEL[file.kind]}
    </Link>
  );
}
