"use client";

import type { ReactNode } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { KINDS, LIMITS, SPREADS } from "./request";
import { DIFF_COLORS, Switch, wholeNumber } from "./ui";
import type { BuilderState } from "./useBuilder";
import type { PickedState } from "./usePicked";

const n = (x: number, word: string) => `${x.toLocaleString("en-IN")} ${word}${x === 1 ? "" : "s"}`;
const paper = "rounded-[22px] bg-[#fbfaf6] p-5 text-[#111] shadow-[0_30px_80px_rgba(0,0,0,0.6)]";
const fieldCls = "mt-1.5 h-11 w-full rounded-xl border border-black/25 bg-white px-3 text-base text-black focus:border-black focus:outline-none focus:ring-4 focus:ring-black/10";

export function MakeButton({ worksheet, pending, disabled, onClick, className }: { worksheet: boolean; pending: boolean; disabled?: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending || disabled}
      className={cn("items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-[var(--color-c6)] font-bold text-black transition-transform hover:-translate-y-0.5 active:translate-y-0 disabled:translate-y-0 disabled:opacity-60", className)}
    >
      {pending ? (<><Spinner className="size-5" /> cooking…</>) : (<>{worksheet ? "make my worksheet" : "make my paper"} <span aria-hidden="true">✨</span></>)}
    </button>
  );
}

const sideButton = "mt-4 hidden min-h-14 w-full px-6 text-lg lg:flex";

function Numbers({ left, right }: { left: { k: string; v: ReactNode }; right: { k: string; v: ReactNode } }) {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-3 border-y-2 border-black py-3">
      {[left, right].map((x) => (
        <div key={x.k}>
          <dt className="label text-black/60">{x.k}</dt>
          <dd className="font-display text-4xl font-extrabold tabular-nums">{x.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Laptop: the paper as it will come out, with the main button. Phones get the bar at the bottom instead. */
export function PaperCard({ b }: { b: BuilderState }) {
  const { est, mix, isWorksheet } = b;
  const byQuestions = b.sizing === "questions";
  return (
    <div className={paper}>
      <p className="label text-black/60">your {isWorksheet ? "worksheet" : "exam paper"}</p>
      <p className="mt-1.5 line-clamp-2 break-words font-display text-xl font-extrabold leading-tight tracking-[-0.03em]">{b.title || "no name yet"}</p>
      <Numbers
        left={byQuestions ? { k: "questions", v: b.count === "" ? "–" : b.count } : { k: "marks", v: b.marks === "" ? "–" : b.marks }}
        right={{ k: "time", v: b.duration === "" ? <span className="text-2xl leading-10">{isWorksheet ? "no limit" : "–"}</span> : <>{b.duration}<span className="text-lg text-black/60"> min</span></> }}
      />
      <dl className="mt-3 space-y-2.5 text-sm">
        <div>
          <dt className="text-black/60">topics</dt>
          <dd className="font-semibold">{b.topicsLabel}</dd>
        </div>
        <div>
          <dt className="text-black/60">difficulty vibe</dt>
          <dd className="font-semibold">
            {byQuestions ? (
              SPREADS.find((s) => s.id === b.spread)!.label
            ) : mix === "any" ? (
              "any"
            ) : (
              <span className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-black/10" role="img" aria-label={`easy ${mix.easy}%, medium ${mix.medium}%, hard ${mix.hard}%`}>
                {(["easy", "medium", "hard"] as const).map((d) => <span key={d} style={{ width: `${mix[d]}%`, background: DIFF_COLORS[d] }} />)}
              </span>
            )}
          </dd>
        </div>
        <div aria-live="polite">
          <dt className="text-black/60">{n(est.available.questions, "question")} to choose from</dt>
          <dd className="font-semibold">{est.questions > 0 ? byQuestions ? `you'd get ${n(est.questions, "question")}, about ${n(est.marks, "mark")}` : `you'd get about ${n(est.marks, "mark")}, chosen to fit` : est.reason}</dd>
          {!est.enough && est.questions > 0 ? <dd className="mt-1 text-[13px] font-semibold text-[#92400e]">{est.reason}</dd> : null}
        </div>
      </dl>
      <MakeButton worksheet={isWorksheet} pending={b.pending} onClick={() => b.build()} className={sideButton} />
    </div>
  );
}

/** Choosing questions yourself: name, time and type sit here; on a phone the button is in the bar. */
export function PickSummary({ b, p }: { b: BuilderState; p: PickedState }) {
  const count = p.picked.length;
  return (
    <div className={paper}>
      <p className="label text-black/60">your {b.isWorksheet ? "worksheet" : "exam paper"}</p>
      <Numbers left={{ k: "questions", v: count }} right={{ k: "marks", v: p.marks }} />
      <label htmlFor="pick-title" className="mt-4 block text-sm font-semibold">name</label>
      <input id="pick-title" value={b.title} maxLength={LIMITS.title} onChange={(e) => b.setTitle(e.target.value)} className={fieldCls} />
      <label htmlFor="pick-time" className="mt-4 block text-sm font-semibold">{b.isWorksheet ? "time in minutes (optional)" : "time in minutes"}</label>
      <input id="pick-time" type="number" inputMode="numeric" min={LIMITS.minMinutes} max={LIMITS.maxMinutes} value={p.duration} placeholder={b.isWorksheet ? "no limit" : ""} onChange={(e) => b.setDuration(wholeNumber(e.target.value))} className={fieldCls} />
      <Switch light label="exam paper or worksheet" value={b.kind} onChange={b.setKind} options={KINDS} className="mt-4 !flex" />
      <PickProblem p={p} className="mt-3 text-[#b91c1c] max-lg:hidden" />
      <MakeButton worksheet={b.isWorksheet} pending={p.pending} disabled={count === 0 || p.tooMany} onClick={p.build} className={sideButton} />
      {count > 0 ? (
        <button type="button" onClick={() => p.setPicked([])} className="mt-2 min-h-10 w-full text-center text-sm font-semibold text-black/65 underline underline-offset-2 hover:text-black">untick everything</button>
      ) : (
        <p className="mt-3 text-center text-sm text-black/65">tick questions in the list to start.</p>
      )}
    </div>
  );
}

function PickProblem({ p, className }: { p: PickedState; className: string }) {
  const text = p.tooMany ? `that's a lot. ${LIMITS.maxPicked} questions is the most for one paper.` : p.error;
  return text ? <p role="alert" className={cn("text-sm font-semibold", className)}>{text}</p> : null;
}

/**
 * Phone and tablet: the main button, always in reach. It is sticky inside the builder, so at the end of the
 * page it comes to rest below the form and above the footer instead of lying on top of them.
 */
export function BottomBar({ b, p }: { b: BuilderState; p: PickedState | null }) {
  const count = p?.picked.length ?? 0;
  const { est } = b;
  return (
    <div className="sticky bottom-0 z-30 -mx-4 mt-5 border-t border-white/15 bg-black px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-6 md:px-6 lg:hidden">
      {p ? <PickProblem p={p} className="mb-2 text-[#ff8a8a]" /> : null}
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm leading-snug" aria-live="polite">
          {p ? (
            <>
              <span className="block font-semibold">{count} ticked</span>
              <span className="block text-white/65">{n(p.marks, "mark")}</span>
            </>
          ) : est.questions > 0 ? (
            <>
              <span className="block font-semibold">{b.sizing === "questions" ? n(est.questions, "question") : `about ${n(est.marks, "mark")}`}</span>
              <span className="block text-white/65">{!est.enough ? `only ${n(est.marks, "mark")} ready` : b.duration === "" ? `about ${n(est.marks, "mark")}` : `${b.duration} min`}</span>
            </>
          ) : (
            <span className="block font-semibold">no questions match</span>
          )}
        </p>
        <MakeButton worksheet={b.isWorksheet} pending={p ? p.pending : b.pending} disabled={p ? count === 0 || p.tooMany : false} onClick={p ? p.build : () => b.build()} className="flex min-h-12 shrink-0 px-5 text-base" />
      </div>
    </div>
  );
}
