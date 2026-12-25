import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { CHECK_EXPLAIN, CHECK_LABEL, type AiqQuestion, type AiqValidation } from "./types";

const CHECK_STYLE: Record<AiqValidation, string> = {
  passed: "border-[var(--color-c2)]/50 bg-[var(--color-c2)]/10 text-[var(--color-c2)]",
  flagged: "border-[var(--color-c1)]/50 bg-[var(--color-c1)]/10 text-[var(--color-c1)]",
  failed: "border-[var(--color-c1)]/50 bg-[var(--color-c1)]/10 text-[var(--color-c1)]",
  unverifiable: "border-white/20 bg-white/5 text-white/65",
};

/** "AI-made": every AI question wears this. */
export function AiBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border border-[var(--color-c4)]/60 bg-[var(--color-c4)]/15 px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--color-c4)]", className)}>
      AI-made
    </span>
  );
}

/** checked ✓ / needs a look / not checked, with the reason on hover and in the screen reader text. */
export function CheckChip({ q }: { q: Pick<AiqQuestion, "validation" | "validationNote"> }) {
  return (
    <span
      title={q.validationNote ? `${CHECK_EXPLAIN[q.validation]} (${q.validationNote})` : CHECK_EXPLAIN[q.validation]}
      className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12px] font-semibold", CHECK_STYLE[q.validation])}
    >
      {CHECK_LABEL[q.validation]}
      <span className="sr-only">. {CHECK_EXPLAIN[q.validation]}</span>
    </span>
  );
}

const partMatches = (a: string | null, label: string) => (a ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") === label.toLowerCase();

/**
 * One AI question as a student would read it (stem, lettered parts, marks), plus its answers and mark scheme behind a
 * "show answers" fold. `children` is the row of buttons under it.
 */
export function AiQuestionCard({
  q,
  number,
  open,
  children,
  header,
}: {
  q: AiqQuestion;
  /** Shown big in front of the question, when it has a place in a paper. */
  number?: number;
  /** Start with the answers visible (the preview does). */
  open?: boolean;
  header?: ReactNode;
  children?: ReactNode;
}) {
  const note = q.validationNote && q.validation !== "passed" ? q.validationNote : null;
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        {number !== undefined ? <span className="font-display text-3xl font-extrabold leading-none tracking-[-0.04em] text-white/90">{number}</span> : null}
        <AiBadge />
        <CheckChip q={q} />
        <span className="text-sm font-semibold">[{q.totalMarks} mark{q.totalMarks === 1 ? "" : "s"}]</span>
        {q.difficulty !== "same" ? <span className="text-xs text-white/55">made {q.difficulty}</span> : null}
        {header}
      </div>
      <div className="mt-3 space-y-2 text-[15px] leading-relaxed text-white/90">
        {q.stem ? <p className="whitespace-pre-line">{q.stem}</p> : null}
        {q.parts.map((p) => (
          <p key={p.label} className="flex items-baseline gap-3">
            <span className="min-w-0 flex-1 whitespace-pre-line">
              <span className="mr-2 font-semibold text-white/70">({p.label})</span>
              {p.text}
            </span>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-white/70">[{p.marks}]</span>
          </p>
        ))}
        {!q.stem && q.parts.length === 0 ? <p className="text-white/50">(empty question)</p> : null}
      </div>
      {note ? <p className="mt-2 text-[13px] text-[var(--color-c1)]">{note}</p> : null}
      {q.answers.length > 0 || q.markScheme.length > 0 ? (
        <details open={open} className="group mt-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm">
          <summary className="-my-2 cursor-pointer py-3 select-none font-semibold text-white/80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-c1)]">answers and mark scheme</summary>
          <div className="mt-3 space-y-3 text-white/80">
            {q.answers.length > 0 ? (
              <div>
                <p className="label text-white/45">answers</p>
                <ul className="mt-1 space-y-1">
                  {q.answers.map((a, i) => (
                    <li key={i} className="whitespace-pre-line">
                      {a.part ? <span className="mr-2 font-semibold text-white/60">({a.part})</span> : null}
                      <span className="font-semibold">{a.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {q.markScheme.length > 0 ? (
              <div>
                <p className="label text-white/45">mark scheme</p>
                <ul className="mt-1 space-y-1.5">
                  {q.markScheme.map((m, i) => (
                    <li key={i} className="flex items-baseline gap-3">
                      <span className="min-w-0 flex-1 whitespace-pre-line">
                        {m.part && q.parts.some((p) => partMatches(m.part, p.label)) ? <span className="mr-2 font-semibold text-white/60">({m.part})</span> : null}
                        {m.text}
                      </span>
                      <span className="shrink-0 tabular-nums text-white/60">[{m.marks}]</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="text-[13px] text-white/50">ai can be wrong. check the answers before you use this.</p>
          </div>
        </details>
      ) : null}
      {children ? <div className="mt-3 flex flex-wrap gap-1.5">{children}</div> : null}
    </div>
  );
}
