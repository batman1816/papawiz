"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export const DIFF_COLORS = { easy: "var(--color-c2)", medium: "var(--color-c1)", hard: "var(--color-c3)" } as const;

export const inputCls =
  "h-12 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15 aria-invalid:border-[var(--color-c3)]";

export function Panel({ title, kicker, children, footer }: { title: string; kicker?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:p-8">
      <h2 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em] md:text-4xl">{title}</h2>
      {kicker ? <p className="mt-2 text-[15px] leading-relaxed text-white/60">{kicker}</p> : null}
      <div className="mt-6">{children}</div>
      {footer ? <div className="mt-8 flex justify-end border-t border-white/10 pt-5">{footer}</div> : null}
    </section>
  );
}

export function NextButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="rounded-full bg-white px-6 py-3 font-semibold text-black transition-transform hover:-translate-y-0.5 disabled:opacity-40">
      {children}
    </button>
  );
}

export function FieldBox({ label, htmlFor, error, hint, children }: { label: string; htmlFor: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="label mb-2 block text-white/55">{label}</label>
      {children}
      {error ? <p role="alert" className="mt-1.5 text-[13px] text-[var(--color-c3)]">{error}</p> : hint ? <p className="mt-1.5 text-[13px] text-white/45">{hint}</p> : null}
    </div>
  );
}

export function ChipGroup({
  legend,
  hint,
  items,
  selected,
  onChange,
  color,
}: {
  legend: string;
  hint: string;
  items: Array<{ key: string; label: string; count?: number }>;
  selected: string[];
  onChange: (v: string[]) => void;
  color: string;
}) {
  return (
    <fieldset>
      <legend className="label mb-3 flex w-full justify-between gap-3 text-white/55">
        <span>{legend}</span>
        <span className="normal-case tracking-normal text-white/35">{hint}</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {items.map((it) => {
          const on = selected.includes(it.key);
          return (
            <button
              key={it.key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? selected.filter((k) => k !== it.key) : [...selected, it.key])}
              className={cn("rounded-full border px-3.5 py-2 text-sm transition-colors", on ? "text-white" : "border-white/15 text-white/65 hover:border-white/40")}
              style={on ? { borderColor: color, background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined}
            >
              {on ? "✓ " : ""}
              {it.label}
              {it.count !== undefined ? <span className="text-white/40"> · {it.count}</span> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** A row of big choices where exactly one is on. */
export function Choice<T extends string>({
  legend,
  value,
  onChange,
  options,
  cols = "sm:grid-cols-3",
}: {
  legend: string;
  value: T;
  onChange: (v: T) => void;
  options: ReadonlyArray<{ id: T; label: string; emoji?: string; sub?: string }>;
  cols?: string;
}) {
  return (
    <fieldset>
      <legend className="label mb-3 text-white/55">{legend}</legend>
      <div className={cn("grid grid-cols-1 gap-2", cols)}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
            className={cn("rounded-2xl px-3 py-3 text-left text-sm font-semibold transition-colors", value === o.id ? "bg-white text-black" : "bg-white/5 text-white/80 hover:bg-white/10")}
          >
            {o.emoji ? <span aria-hidden="true" className="mr-1.5">{o.emoji}</span> : null}
            {o.label}
            {o.sub ? <span className={cn("label mt-1 block text-[10px]", value === o.id ? "text-black/55" : "text-white/40")}>{o.sub}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] px-4 py-3">
      <dt className="label text-white/45">{k}</dt>
      <dd className="mt-1 truncate font-semibold">{v}</dd>
    </div>
  );
}

/** One line of live numbers: what the filters leave and what a build would roughly give. */
export function EstimateStrip({ questions, marks, minutes, available, enough, reason, worksheet }: { questions: number; marks: number; minutes: number; available: number; enough: boolean; reason: string | null; worksheet: boolean }) {
  return (
    <div aria-live="polite" className={cn("rounded-2xl border px-4 py-3 text-sm", enough ? "border-[var(--color-c2)]/40 bg-[var(--color-c2)]/[0.07]" : "border-[var(--color-c1)]/40 bg-[var(--color-c1)]/[0.07]")}>
      <p className="font-semibold">
        <span aria-hidden="true">{enough ? "✨ " : "👀 "}</span>
        {available.toLocaleString("en-IN")} {available === 1 ? "question matches" : "questions match"}
        {questions > 0 ? (
          <span className="text-white/70">
            {" "}
            · you&apos;d get about {questions} {questions === 1 ? "question" : "questions"}, {marks} {marks === 1 ? "mark" : "marks"}
            {worksheet ? "" : `, ~${minutes} min`}
          </span>
        ) : null}
      </p>
      {reason ? <p className="mt-1 text-white/65">{reason}</p> : null}
    </div>
  );
}
