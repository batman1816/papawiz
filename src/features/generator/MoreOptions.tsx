"use client";

import { cn } from "@/lib/cn";
import { Filters } from "./Filters";
import { LIMITS, ORDERINGS, SPREADS } from "./request";
import { Choice, DIFF_COLORS, FieldBox, inputCls, wholeNumber } from "./ui";
import type { BuilderState } from "./useBuilder";

const SIZINGS = [
  { id: "marks", label: "by marks", sub: "uses the length above" },
  { id: "questions", label: "by number of questions", sub: "you type how many" },
] as const;

/** Everything a first-time student can ignore. Closed until it is asked for, or until something in it needs fixing. */
export function MoreOptions({ b }: { b: BuilderState }) {
  const { errors } = b;
  const hidden = errors.title || errors.count || errors.duration || errors.mix || errors.seed;
  const split = b.mixMode === "any" || b.mixMode === "custom" ? b.mixMode : "chosen";
  return (
    <details open={b.moreOpen} onToggle={(e) => b.setMoreOpen(e.currentTarget.open)} className="group border-t border-white/10">
      <summary className="flex min-h-16 list-none items-center justify-between gap-4 px-5 py-4 hover:bg-white/[0.03] md:px-7">
        <span>
          <span className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">more options</span>
          <span className={cn("block text-sm", hidden ? "text-[#ff8a8a]" : "text-white/60")}>
            {hidden ? "something in here needs fixing" : b.changedOptions > 0 ? `${b.changedOptions} changed` : "name, time, years, question types and the nerd settings"}
          </span>
        </span>
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full border border-white/15 text-xl text-white/75 transition-transform group-open:rotate-45">+</span>
      </summary>

      <div className="grid gap-8 px-5 pb-7 pt-2 md:px-7">
        <div className="grid gap-5 sm:grid-cols-2">
          <FieldBox label="name" htmlFor="title" error={errors.title}>
            <input id="title" value={b.title} maxLength={LIMITS.title} onChange={(e) => b.setTitle(e.target.value)} className={inputCls} aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? "title-note" : undefined} />
          </FieldBox>
          <FieldBox
            label={b.isWorksheet ? "time in minutes (optional)" : "time in minutes"}
            htmlFor="duration"
            error={errors.duration}
            hint={
              b.isWorksheet ? (
                "leave it empty for no time limit."
              ) : b.examTime !== null ? (
                <button type="button" className="min-h-10 underline underline-offset-2 hover:text-white" onClick={b.clearExamTime}>use the suggested time</button>
              ) : (
                "suggested: about 1.2 minutes a mark."
              )
            }
          >
            <input id="duration" type="number" inputMode="numeric" min={LIMITS.minMinutes} max={LIMITS.maxMinutes} value={b.duration} placeholder={b.isWorksheet ? "no limit" : undefined} onChange={(e) => b.setDuration(wholeNumber(e.target.value))} className={inputCls} aria-invalid={Boolean(errors.duration)} aria-describedby="duration-note" />
          </FieldBox>
        </div>

        <div>
          <p className="mb-3 text-sm font-semibold text-white/80">set the length</p>
          <Choice label="set the length" value={b.sizing} onChange={b.setSizing} options={SIZINGS} cols="sm:grid-cols-2" />
          {b.sizing === "questions" ? (
            <div className="mt-5 grid gap-5">
              <FieldBox label="how many questions" htmlFor="count" error={errors.count} hint={`${b.est.available.questions.toLocaleString("en-IN")} match right now.`}>
                <input id="count" type="number" inputMode="numeric" min={LIMITS.minQuestions} max={LIMITS.maxQuestions} value={b.count} onChange={(e) => b.setCount(wholeNumber(e.target.value))} className={cn(inputCls, "sm:max-w-[12rem]")} aria-invalid={Boolean(errors.count)} aria-describedby="count-note" />
              </FieldBox>
              <div>
                <p className="mb-3 text-sm font-semibold text-white/80">spread</p>
                <Choice label="spread" value={b.spread} onChange={b.setSpread} options={SPREADS} />
              </div>
            </div>
          ) : null}
        </div>

        {b.sizing === "marks" ? (
          <div>
            <p className="mb-3 text-sm font-semibold text-white/80">difficulty split</p>
            <Choice<"chosen" | "any" | "custom">
              label="difficulty split"
              value={split}
              onChange={(v) => { if (v !== split) b.setMixMode(v === "chosen" ? "balanced" : v); }}
              options={[
                { id: "chosen", label: "chill, balanced or sweaty", sub: "uses the choice above" },
                { id: "any", label: "any difficulty", emoji: "🤷", sub: "no split at all" },
                { id: "custom", label: "custom mix", emoji: "🎛️", sub: "you type the percentages" },
              ]}
            />
            {b.mixMode === "custom" ? (
              <div className="mt-4 grid grid-cols-3 gap-3">
                {(["easy", "medium", "hard"] as const).map((d) => (
                  <div key={d}>
                    <label htmlFor={`mix-${d}`} className="mb-1.5 flex items-center gap-1.5 text-sm text-white/75">
                      <span className="size-2 rounded-full" style={{ background: DIFF_COLORS[d] }} aria-hidden="true" />
                      {d} %
                    </label>
                    <input id={`mix-${d}`} type="number" inputMode="numeric" min={0} max={100} value={b.custom[d]} onChange={(e) => b.setCustom({ ...b.custom, [d]: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) })} className={inputCls} aria-invalid={Boolean(errors.mix)} aria-describedby={errors.mix ? "mix-note" : undefined} />
                    <p className="mt-1 text-xs text-white/55">{b.est.available.byDifficulty[d]} marks ready</p>
                  </div>
                ))}
              </div>
            ) : null}
            {errors.mix ? <p id="mix-note" role="alert" className="mt-2 text-[13px] text-[#ff8a8a]">{errors.mix}</p> : null}
          </div>
        ) : null}

        <Filters b={b} />

        <div className="grid gap-5 sm:grid-cols-2">
          <FieldBox label="question order" htmlFor="ordering">
            <select id="ordering" value={b.ordering} onChange={(e) => b.setOrdering(e.target.value as typeof b.ordering)} className={cn(inputCls, "[&>option]:bg-[#141416]")}>
              {ORDERINGS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </FieldBox>
          <FieldBox label="seed (optional)" htmlFor="seed" error={errors.seed} hint="same seed + same settings = same paper.">
            <input id="seed" inputMode="numeric" value={b.seed} onChange={(e) => b.setSeed(e.target.value.trim())} placeholder="random" className={inputCls} aria-invalid={Boolean(errors.seed)} aria-describedby="seed-note" />
          </FieldBox>
        </div>
      </div>
    </details>
  );
}
