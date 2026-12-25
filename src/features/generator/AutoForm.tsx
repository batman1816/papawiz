"use client";

import { cn } from "@/lib/cn";
import { Topics } from "./Filters";
import { MoreOptions } from "./MoreOptions";
import { KINDS, LENGTHS, LIMITS, MIX_PRESETS, suggestedMinutes } from "./request";
import { Choice, Section, Switch, inputCls, wholeNumber } from "./ui";
import type { BuilderState } from "./useBuilder";

/** "make it for me": four plain questions, then everything else behind "more options". */
export function AutoForm({ b }: { b: BuilderState }) {
  const byQuestions = b.sizing === "questions";
  const preset = MIX_PRESETS.find((p) => p.id === b.mixMode)?.id ?? null;
  return (
    <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#0d0d0d]">
      <Section id="q-topics" title="topics" note={b.topicsUsable && b.checked.size === 0 ? "everything is in. tick chapters to narrow it down." : undefined}>
        <Topics b={b} />
      </Section>

      <Section id="q-length" title="length">
        {byQuestions ? (
          <Instead text={b.count === "" ? "sized by number of questions, in more options." : `${b.count} ${b.count === 1 ? "question" : "questions"}, set in more options.`} button="use marks instead" onClick={() => b.setSizing("marks")} />
        ) : (
          <>
            <Choice
              label="length"
              value={LENGTHS.find((l) => l.marks === b.marks)?.id ?? null}
              onChange={(id) => b.setMarks(LENGTHS.find((l) => l.id === id)!.marks)}
              options={LENGTHS.map((l) => ({ id: l.id, label: l.label, sub: b.isWorksheet ? `${l.marks} marks` : `${l.marks} marks, ${suggestedMinutes(l.marks)} min` }))}
              cols="grid-cols-2 sm:grid-cols-4"
            />
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <label htmlFor="marks" className="text-[15px] text-white/75">or type your own</label>
              <input id="marks" type="number" inputMode="numeric" min={LIMITS.minMarks} max={LIMITS.maxMarks} value={b.marks} onChange={(e) => b.setMarks(wholeNumber(e.target.value))} className={cn(inputCls, "!w-24")} aria-invalid={Boolean(b.errors.marks)} aria-describedby="marks-note" />
              <span className="text-[15px] text-white/75">marks</span>
            </div>
            {b.errors.marks ? (
              <p id="marks-note" role="alert" className="mt-2 text-[13px] text-[#ff8a8a]">{b.errors.marks}</p>
            ) : (
              <p id="marks-note" className="mt-2 text-[13px] text-white/55">{b.isWorksheet ? "a worksheet can land a little under this." : b.allowOverBy ? `up to ${b.allowOverBy} marks over this is allowed now.` : "your paper never goes over this."}</p>
            )}
          </>
        )}
      </Section>

      <Section id="q-difficulty" title="difficulty vibe">
        {byQuestions ? (
          <p className="text-[15px] text-white/65">when you set the number of questions, the spread in more options decides this.</p>
        ) : (
          <>
            <Choice label="difficulty" value={preset} onChange={b.setMixMode} options={MIX_PRESETS} cols="grid-cols-3" />
            {preset ? null : <p className="mt-3 text-[13px] text-white/55">{b.mixMode === "any" ? "any difficulty" : "a custom mix"} is set in more options.</p>}
          </>
        )}
      </Section>

      <Section id="q-kind" title="exam paper or worksheet?">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Switch label="exam paper or worksheet" value={b.kind} onChange={b.setKind} options={KINDS} />
          <p className="text-sm text-white/60">{KINDS.find((k) => k.id === b.kind)!.sub}</p>
        </div>
      </Section>

      <MoreOptions b={b} />
    </div>
  );
}

function Instead({ text, button, onClick }: { text: string; button: string; onClick: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-white/75">
      {text}
      <button type="button" onClick={onClick} className="min-h-10 font-semibold text-c6 underline underline-offset-4">{button}</button>
    </p>
  );
}
