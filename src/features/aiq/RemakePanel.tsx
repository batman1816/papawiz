"use client";

import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { remakeAction } from "./actions";
import { AiQuestionCard } from "./AiQuestionCard";
import type { AiqQuestion, RemakeOutcome } from "./types";
import { AI_CAN_BE_WRONG } from "./types";
import { DIFFICULTIES, EXTRA_MAX, FORMATS, MAX_COUNT, MAX_MARKS, type Difficulty, type FormatChoice } from "@/services/ai/question";

const field =
  "w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c4)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c4)]/15";
const btn = "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-40";

const DIFF_LABEL: Record<Difficulty, string> = { same: "same difficulty", easier: "a bit easier", harder: "a bit harder" };
const FORMAT_LABEL: Record<FormatChoice, string> = { same: "same kind of question", "short answer": "short answer", structured: "structured (parts a, b, c)", "multiple choice": "multiple choice (1 mark)" };

export type RemakeSource = { id: string; /** "0580 · May/Jun 2023 · paper 4 · Q5" */ label: string };

/**
 * "AI remake": pick the marks, difficulty, how many and the kind, then the AI writes new questions from one past-paper
 * question. Shows each result with its answers and mark scheme, and whatever buttons `actions` gives (use it, add it).
 */
export function RemakePanel({
  source,
  defaultMarks,
  actions,
  onClose,
  idPrefix,
}: {
  source: RemakeSource;
  /** Prefilled marks (the question's re-marked value, else the board's). */
  defaultMarks: number;
  /** Buttons under each result. `busy` is true while the parent is saving something. */
  actions?: (q: AiqQuestion, busy: boolean) => ReactNode;
  onClose?: () => void;
  idPrefix?: string;
}) {
  const uid = useId();
  const p = idPrefix ?? uid;
  const [marks, setMarks] = useState(String(Math.min(Math.max(defaultMarks, 1), MAX_MARKS)));
  const [difficulty, setDifficulty] = useState<Difficulty>("same");
  const [count, setCount] = useState(1);
  const [format, setFormat] = useState<FormatChoice>("same");
  const [extra, setExtra] = useState("");
  const [pending, start] = useTransition();
  const [outcome, setOutcome] = useState<RemakeOutcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const m = Math.round(Number(marks));
    if (!Number.isFinite(m) || m < 1 || m > MAX_MARKS) return setProblem(`marks must be between 1 and ${MAX_MARKS}.`);
    if (format === "multiple choice" && m !== 1) return setProblem("multiple choice questions are 1 mark. set the marks to 1 or pick another kind.");
    setProblem(null);
    setOutcome(null);
    start(async () => {
      try {
        const res = await remakeAction({ sourceId: source.id, basedOn: source.label, options: { count, difficulty, format, targetMarks: m, extra: extra.slice(0, EXTRA_MAX) } });
        setOutcome(res);
        // keep keyboard and screen reader users where the result is
        queueMicrotask(() => resultRef.current?.focus());
      } catch {
        setOutcome({ state: "error", message: "couldn't reach the server. check your connection and try again.", questions: [], creditsLeft: null });
      }
    });
  }

  const cost = `${count} credit${count === 1 ? "" : "s"}`;

  return (
    <div className="rounded-2xl border border-[var(--color-c4)]/40 bg-[var(--color-c4)]/[0.05] p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">✨ ai remake</h3>
          <p className="mt-1 text-sm text-white/60">
            writes new questions like <span className="font-mono text-xs text-white/75">{source.label || "this one"}</span>: new numbers and words, same skill, with a mark scheme.
          </p>
        </div>
        {onClose ? (
          <button type="button" onClick={onClose} className={cn(btn, "h-9 px-3 text-sm text-white/65 hover:bg-white/10")}>
            close
          </button>
        ) : null}
      </div>

      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${p}-marks`} className="label mb-2 block text-white/55">marks (1 to {MAX_MARKS})</label>
          <input id={`${p}-marks`} type="number" inputMode="numeric" min={1} max={MAX_MARKS} value={marks} onChange={(e) => setMarks(e.target.value)} className={cn(field, "h-12")} />
          <p className="mt-1.5 text-[13px] text-white/45">the new question is worth exactly this. the parts add up to it.</p>
        </div>
        <div>
          <label htmlFor={`${p}-count`} className="label mb-2 block text-white/55">how many new questions</label>
          <select id={`${p}-count`} value={count} onChange={(e) => setCount(Number(e.target.value))} className={cn(field, "h-12")}>
            {Array.from({ length: MAX_COUNT }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-[13px] text-white/45">costs {cost}.</p>
        </div>
        <div>
          <label htmlFor={`${p}-diff`} className="label mb-2 block text-white/55">difficulty</label>
          <select id={`${p}-diff`} value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)} className={cn(field, "h-12")}>
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {DIFF_LABEL[d]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${p}-format`} className="label mb-2 block text-white/55">kind of question</label>
          <select id={`${p}-format`} value={format} onChange={(e) => setFormat(e.target.value as FormatChoice)} className={cn(field, "h-12")}>
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABEL[f]}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${p}-extra`} className="label mb-2 block text-white/55">anything else? (optional)</label>
          <input id={`${p}-extra`} value={extra} maxLength={EXTRA_MAX} onChange={(e) => setExtra(e.target.value)} placeholder="e.g. use taka and a bangladesh setting" className={cn(field, "h-12")} />
          <p className="mt-1.5 text-[13px] text-white/45">{extra.length}/{EXTRA_MAX}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={pending} className={cn(btn, "h-12 bg-[var(--color-c6)] px-6 text-black hover:bg-[var(--color-accent-ink)]")}>
            {pending ? <Spinner /> : <span aria-hidden="true">✨</span>} {pending ? "writing…" : outcome?.state === "done" ? "make more" : "remake it"}
          </button>
          <p className="text-[13px] text-white/50">{AI_CAN_BE_WRONG}</p>
        </div>
      </form>

      <div aria-live="polite" className="mt-3">
        {pending ? <p className="text-sm text-white/70">the ai is writing and then checking its own answers with a second ai. that takes up to a minute or two. keep this page open.</p> : null}
        {problem ? (
          <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">{problem}</p>
        ) : null}
      </div>

      <div ref={resultRef} tabIndex={-1} className="outline-none">
        {outcome && outcome.state !== "done" ? (
          <p role="alert" className="mt-2 rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
            {outcome.message}
            {outcome.state === "not_premium" ? (
              <>
                {" "}
                <a href="/upgrade" className="underline">see premium</a>
              </>
            ) : null}
          </p>
        ) : null}
        {outcome?.state === "done" ? (
          <div className="mt-2 space-y-4">
            <p className="rounded-2xl border border-[var(--color-c2)]/30 bg-[var(--color-c2)]/10 px-4 py-3 text-sm text-[var(--color-c2)]">
              {outcome.message}
              {outcome.creditsLeft !== null ? ` you have ${outcome.creditsLeft} ai credit${outcome.creditsLeft === 1 ? "" : "s"} left this month.` : ""}
            </p>
            <ul className="space-y-3">
              {outcome.questions.map((q) => (
                <li key={q.id} className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-4">
                  <AiQuestionCard q={q} open>
                    {actions?.(q, pending)}
                  </AiQuestionCard>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
