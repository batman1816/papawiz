"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export const DIFF_COLORS = { easy: "var(--color-c2)", medium: "var(--color-c1)", hard: "var(--color-c3)" } as const;

export const inputCls =
  "h-12 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-base text-white placeholder:text-white/45 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15 aria-invalid:border-[var(--color-c3)]";

/** What a number input holds: a whole number, or "" while it is empty. */
export const wholeNumber = (text: string): number | "" => (text === "" || !Number.isFinite(Number(text)) ? "" : Math.round(Number(text)));

export function Panel({ title, kicker, children }: { title: string; kicker?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:p-7">
      <h2 className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em] md:text-3xl">{title}</h2>
      {kicker ? <div className="mt-2 text-[15px] leading-relaxed text-white/65">{kicker}</div> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** One question of the form: a plain heading, a short note, and the choices. */
export function Section({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-white/10 px-5 py-6 first:border-t-0 md:px-7">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">{title}</h2>
        {note ? <p className="text-sm text-white/60">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function FieldBox({ label, htmlFor, error, hint, children }: { label: string; htmlFor: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-2 block text-sm font-semibold text-white/80">{label}</label>
      {children}
      {error || hint ? (
        <div id={`${htmlFor}-note`} className="mt-1.5 text-[13px]">
          {error ? <p role="alert" className="text-[#ff8a8a]">{error}</p> : null}
          {hint ? <div className="text-white/55">{hint}</div> : null}
        </div>
      ) : null}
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
      <legend className="mb-3 flex w-full flex-wrap justify-between gap-x-3 text-sm">
        <span className="font-semibold text-white/80">{legend}</span>
        <span className="text-white/55">{hint}</span>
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
              className={cn("min-h-10 rounded-full border px-3.5 py-2 text-sm transition-colors", on ? "text-white" : "border-white/15 text-white/75 hover:border-white/40")}
              style={on ? { borderColor: color, background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined}
            >
              {on ? "✓ " : ""}
              {it.label}
              {it.count !== undefined ? <span className="text-white/55"> · {it.count}</span> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** A row of choices where at most one is on. `label` names the group for screen readers. */
export function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
  cols = "sm:grid-cols-3",
}: {
  label: string;
  value: T | null;
  onChange: (v: T) => void;
  options: ReadonlyArray<{ id: T; label: string; emoji?: string; sub?: string }>;
  cols?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("grid gap-2", cols)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn("flex min-h-12 flex-col justify-start rounded-2xl px-3.5 py-3 text-left font-semibold sm:px-4 transition-colors", value === o.id ? "bg-white text-black" : "bg-white/[0.06] text-white/85 hover:bg-white/[0.12]")}
        >
          <span>
            {o.label}
            {/* three columns are too narrow on a phone for "balanced ⚖️", so there every emoji gets its own line */}
            {o.emoji ? <span aria-hidden="true" className={cn(cols === "grid-cols-3" && "max-sm:block")}> {o.emoji}</span> : null}
          </span>
          {o.sub ? <span className={cn("mt-0.5 block text-[13px] leading-snug font-normal", value === o.id ? "text-black/65" : "text-white/60")}>{o.sub}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** A small either/or switch. `light` is for the white summary card. */
export function Switch<T extends string>({ label, value, onChange, options, light = false, className }: { label: string; value: T; onChange: (v: T) => void; options: ReadonlyArray<{ id: T; label: string }>; light?: boolean; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex max-w-full rounded-full p-1", light ? "bg-[#e9e8e3]" : "bg-[#1d1d1f]", className)}>
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            className={cn("min-h-10 flex-auto whitespace-nowrap rounded-full px-3.5 py-2 text-sm sm:px-5 font-semibold transition-colors", on ? (light ? "bg-black text-white" : "bg-white text-black") : light ? "text-black/65 hover:text-black" : "text-white/75 hover:text-white")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
