"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { AutoForm } from "./AutoForm";
import { Filters, Topics } from "./Filters";
import { PickPanel } from "./PickPanel";
import { ResultBox } from "./ResultBox";
import { BottomBar, PaperCard, PickSummary } from "./Summary";
import type { Entry } from "./types";
import { Switch } from "./ui";
import { useBuilder, type BuilderProps } from "./useBuilder";
import { usePicked } from "./usePicked";

const TABS = [
  { id: "random", label: "make it for me" },
  { id: "pick", label: "choose questions myself" },
] as const;

/**
 * Makes a paper on one page. Two ways in: we choose the questions, or the student ticks them. A link to one
 * past paper (`open`) starts on that paper with all its questions ticked.
 */
export function Builder(props: BuilderProps) {
  const open = props.open ?? null;
  const [entry, setEntry] = useState<Entry>(open ? "yearwise" : "random");
  const b = useBuilder(props);
  const p = usePicked(b, entry, open);
  const typeNames = useMemo(() => new Map(b.types.map((t) => [t.id, t.name])), [b.types]);
  const auto = entry === "random";
  const opened = entry === "yearwise" ? open : null;

  return (
    <div className="**:scroll-mt-24 max-lg:**:scroll-mb-32">
      {opened ? null : (
        <div className="mb-5 flex flex-col gap-x-6 gap-y-1 sm:flex-row sm:items-center">
          <Switch label="how to choose the questions" value={auto ? "random" : "pick"} onChange={(e) => { setEntry(e); b.clearResult(); }} options={TABS} className="max-sm:!flex" />
          <p className="text-sm text-white/65">
            want a whole past paper?{" "}
            <Link href="/past-papers" className="inline-block py-2.5 font-semibold text-c6 underline underline-offset-4">go to past papers</Link>
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,350px)]">
        <div className="min-w-0">
          {auto ? (
            <>
              <div ref={b.resultRef} tabIndex={-1} className={cn("outline-none", b.result && "mb-5")}>
                {b.result ? <ResultBox result={b.result} pending={b.pending} onFix={b.applyFix} onKeep={(seed) => b.build({ accept: true, seed })} onAdjust={() => { b.clearResult(); b.setFocus({ id: "marks" }); }} /> : null}
              </div>
              <AutoForm b={b} />
            </>
          ) : (
            <PickPanel
              key={opened ? "open" : "pick"}
              source={opened}
              rows={p.rows}
              pool={p.pool}
              index={b.index}
              typeNames={typeNames}
              filters={{ include: b.include, exclude: b.exclude, ...b.filters }}
              selected={p.picked}
              setSelected={p.setPicked}
              filterBody={
                <>
                  <Topics b={b} />
                  <Filters b={b} />
                </>
              }
              onAddMore={() => setEntry("pick")}
              status={p.status}
            />
          )}
        </div>

        <aside aria-label="your paper" className={cn("min-w-0 lg:sticky lg:top-24 lg:self-start", auto && "hidden lg:block")}>
          {auto ? <PaperCard b={b} /> : <PickSummary b={b} p={p} />}
        </aside>
      </div>

      <BottomBar b={b} p={auto ? null : p} />
    </div>
  );
}
