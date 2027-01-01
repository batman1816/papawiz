"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { reportQuestionAction } from "./actions";
import { NOTE_MAX, REASONS, type ReasonKey } from "./reasons";

type Props = {
  /** A past-paper question, or null for an AI-made one. */
  questionId: string | null;
  aiQuestionId: string | null;
  /** The number shown in the paper, for screen readers: "report a problem with question 3". */
  number: number;
};

type Phase = "idle" | "done" | "already";

/**
 * "report a problem" for one question: pick what's wrong (chips), maybe add a note, send. For an AI-made question the
 * reporter can choose to share its text with the team: staff never see anyone's private AI questions otherwise.
 */
export function ReportButton({ questionId, aiQuestionId, number }: Props) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [picked, setPicked] = useState<ReasonKey[]>([]);
  const [note, setNote] = useState("");
  const [share, setShare] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const trigger = useRef<HTMLButtonElement>(null);
  const isAi = aiQuestionId !== null;
  const sent = phase !== "idle";

  function toggle(key: ReasonKey) {
    setError(null);
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
  }

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function send() {
    if (picked.length === 0) return setError("pick at least one thing that's wrong.");
    setError(null);
    start(async () => {
      const res = await reportQuestionAction({ questionId, aiQuestionId, reasons: picked, note, share });
      if (res.ok) setPhase(res.already ? "already" : "done");
      else setError(res.message);
    });
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={`${uid}-panel`}
        aria-label={sent ? `reported: question ${number}` : `report a problem with question ${number}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-11 items-center justify-center gap-2 rounded-full px-3 text-sm font-semibold transition-colors",
          sent ? "text-[var(--color-c2)] hover:bg-white/5" : "text-white/60 hover:bg-white/5 hover:text-[var(--color-c3)]",
        )}
      >
        <span aria-hidden="true">{sent ? "✓" : "⚑"}</span> {sent ? "reported" : "report"}
      </button>
      {open ? (
        <div
          id={`${uid}-panel`}
          role="group"
          aria-label={`report a problem with question ${number}`}
          onKeyDown={(e) => e.key === "Escape" && close()}
          className="mt-1 w-full basis-full rounded-2xl border border-white/15 bg-white/[0.03] p-4"
        >
          {sent ? (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-white/85">
                {phase === "already" ? "you already reported this one. we're looking at it 🙏" : "thanks 🙏 we'll check it. you just made papawiz better."}
              </p>
              <button type="button" onClick={close} className="h-9 rounded-full border border-white/20 px-4 text-sm font-semibold hover:bg-white/10">
                close
              </button>
            </div>
          ) : (
            <>
              <p id={`${uid}-what`} className="label text-white/55">what&apos;s wrong with it?</p>
              <div role="group" aria-labelledby={`${uid}-what`} className="mt-2 flex flex-wrap gap-2">
                {REASONS.map((r) => {
                  const on = picked.includes(r.key);
                  return (
                    <button
                      key={r.key}
                      type="button"
                      aria-pressed={on}
                      disabled={pending}
                      onClick={() => toggle(r.key)}
                      className={cn(
                        "inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors disabled:opacity-50",
                        on ? "border-[var(--color-c6)] bg-[var(--color-c6)] text-black" : "border-white/20 text-white/80 hover:border-white/50",
                      )}
                    >
                      <span aria-hidden="true">{r.emoji}</span> {r.label}
                    </button>
                  );
                })}
              </div>

              <label htmlFor={`${uid}-note`} className="label mt-4 block text-white/55">
                anything to add? (optional)
              </label>
              <textarea
                id={`${uid}-note`}
                rows={2}
                maxLength={NOTE_MAX}
                value={note}
                disabled={pending}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. part (b) says 3 marks but the picture shows 4"
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15"
              />
              <p className="mt-1 text-right text-[12px] tabular-nums text-white/40" aria-hidden="true">
                {note.length}/{NOTE_MAX}
              </p>

              {isAi ? (
                <label className="mt-2 flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3 text-sm text-white/75">
                  <input type="checkbox" checked={share} disabled={pending} onChange={(e) => setShare(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-c6)]" />
                  <span>
                    <span className="font-semibold text-white">share this question with the team</span>
                    <span className="block text-[13px] text-white/50">
                      without this, we only get your note: your ai-made questions stay private. tick it and we get a copy of this question&apos;s text so we can see what went wrong.
                    </span>
                  </span>
                </label>
              ) : null}

              {error ? (
                <p role="alert" className="mt-3 text-sm text-[#ffb3b3]">
                  {error}
                </p>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={send}
                  disabled={pending || picked.length === 0}
                  aria-busy={pending || undefined}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--color-c6)] px-6 text-sm font-semibold text-black transition-colors hover:bg-[var(--color-accent-ink)] disabled:opacity-40"
                >
                  {pending ? <Spinner /> : null} {pending ? "sending…" : "send report"}
                </button>
                <button type="button" onClick={close} disabled={pending} className="h-11 rounded-full px-4 text-sm text-white/65 hover:bg-white/5">
                  cancel
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
