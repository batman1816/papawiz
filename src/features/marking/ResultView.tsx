"use client";

import Link from "next/link";
import { useState } from "react";
import { correctMark, percentOf, practiseList, type MarkingResult, type ResultItem } from "@/services/ai/marking";
import { cn } from "@/lib/cn";
import { correctMarkAction } from "./actions";
import { DeleteEverything } from "./DeleteEverything";

const tone = (awarded: number, max: number) => (awarded >= max ? "var(--color-c2)" : awarded <= 0 ? "var(--color-c3)" : "var(--color-c1)");
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** One mark box: the person's own mark for a part. The AI's mark stays shown next to it. */
function MarkBox({ id, item, partIndex, onSaved }: { id: string; item: ResultItem; partIndex: number; onSaved: (r: { awarded: number; total: number }, value: number) => void }) {
  const part = item.parts[partIndex]!;
  const [value, setValue] = useState(String(part.awarded));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `mark-${item.key}-${partIndex}`;
  const n = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= part.max;
  const dirty = valid && n !== part.awarded;

  async function save() {
    if (!valid) return;
    if (!dirty) return setOpen(false);
    setBusy(true);
    setError(null);
    const res = await correctMarkAction(id, item.key, partIndex, n).catch(() => ({ ok: false as const, error: "couldn't save. check your connection and try again." }));
    setBusy(false);
    if (res.ok) {
      setOpen(false);
      onSaved(res, n);
    } else setError(res.error);
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="no-print min-h-10 w-fit text-[13px] text-white/55 underline underline-offset-4 hover:text-white">
        change this mark
      </button>
    );
  }
  return (
    <div className="no-print flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={inputId} className="text-white/60">
        the right mark
      </label>
      <input
        id={inputId}
        autoFocus
        type="number"
        inputMode="numeric"
        min={0}
        max={part.max}
        step={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && void save()}
        aria-invalid={!valid || undefined}
        aria-describedby={error ? `${inputId}-err` : undefined}
        className="h-10 w-16 rounded-lg border border-white/20 bg-white/[0.04] px-2 text-center text-white focus:border-[var(--color-c6)] focus:outline-none focus:ring-2 focus:ring-[var(--color-c6)]/30 aria-invalid:border-[var(--color-c3)]"
      />
      <span className="text-white/45">/ {part.max}</span>
      <button type="button" onClick={save} disabled={!valid || busy} className="h-10 rounded-full border border-white/20 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-35">
        {busy ? "saving…" : "save"}
      </button>
      {!valid ? <span className="text-[13px] text-[#ffb3b3]">0 to {part.max}, whole marks</span> : null}
      {error ? (
        <span id={`${inputId}-err`} role="alert" className="text-[13px] text-[#ffb3b3]">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function ResultView({ id, label, paperTitle, date, initial, photosKept }: { id: string; label: string; paperTitle: string | null; date: string; initial: MarkingResult; photosKept: boolean }) {
  const [result, setResult] = useState(initial);
  const pct = percentOf(result.awarded, result.total);
  const flagged = result.items.filter((i) => i.needsLook);
  const practise = practiseList(result);
  const anyAi = result.items.some((i) => i.aiMade);
  const corrected = result.items.filter((i) => i.corrected).length;

  function applyCorrection(key: string, partIndex: number, value: number) {
    setResult((r) => correctMark(r, key, partIndex, value) ?? r);
  }

  return (
    <div className="check-sheet grid gap-8">
      <style>{`@media print {
        body header, body footer, .no-print { display: none !important; }
        html, body { background: #fff !important; }
        .check-sheet, .check-sheet * { color: #111 !important; background: transparent !important; border-color: #aaa !important; box-shadow: none !important; }
        .check-sheet details > summary { display: none; }
        .check-sheet details > *:not(summary) { display: block !important; }
        .check-sheet li, .check-sheet article { break-inside: avoid; }
      }`}</style>

      <div className="rounded-2xl border border-[var(--color-c1)]/40 bg-[var(--color-c1)]/10 px-4 py-3 text-sm leading-relaxed text-[var(--color-c1)]">
        <strong>AI estimate, not an official mark.</strong> the AI can be wrong, and a human marker may decide differently. check anything flagged, and fix any mark you disagree with.
      </div>

      <section aria-labelledby="score-h" className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 md:p-8">
        <p className="label text-white/45">
          {label}
          {paperTitle ? ` · ${paperTitle}` : ""} · {date}
        </p>
        <h2 id="score-h" className="sr-only">
          your score
        </h2>
        <p className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <span className="mega text-[clamp(4rem,14vw,8rem)]" aria-label={`${fmt(result.awarded)} out of ${result.total} marks`}>
            {fmt(result.awarded)}
            <span className="text-white/35">/{result.total}</span>
          </span>
          <span className="font-display text-4xl font-extrabold tracking-[-0.04em]" style={{ color: "var(--color-c6)" }}>
            {pct}%
          </span>
        </p>
        <p className="mt-3 max-w-xl text-sm text-white/60">
          this is not a grade. grade boundaries change for every exam.
          {corrected > 0 ? ` ${corrected} question${corrected === 1 ? "" : "s"} corrected by you, the total is worked out again.` : ""}
        </p>
        <div className="no-print mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={() => window.print()} className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black transition-colors hover:bg-white/85">
            <span aria-hidden="true">🖨️</span> print or save as PDF
          </button>
          <Link href="/check/new" className="inline-flex h-11 items-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white hover:bg-white/10">
            check another paper
          </Link>
        </div>
      </section>

      {flagged.length > 0 ? (
        <section aria-labelledby="look-h" className="rounded-3xl border border-[var(--color-c1)]/40 p-5">
          <h2 id="look-h" className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">
            needs a second look ({flagged.length})
          </h2>
          <p className="mt-1 text-sm text-white/65">the AI wasn&apos;t sure about these, or the writing was hard to read: {flagged.map((i) => `q${i.number}`).join(", ")}.</p>
        </section>
      ) : null}

      {practise.length > 0 ? (
        <section aria-labelledby="practise-h">
          <h2 id="practise-h" className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">
            what to practise
          </h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {practise.map((p) => (
              <li key={p.label} className="rounded-2xl border border-white/10 bg-[#0d0d0d] px-4 py-3">
                <p className="font-semibold capitalize">{p.label}</p>
                <p className="text-sm text-white/60">
                  lost {fmt(p.lost)} of {p.max} {p.max === 1 ? "mark" : "marks"} · {p.questions.map((q) => `q${q}`).join(", ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="rounded-2xl border border-white/10 px-4 py-3 text-sm text-white/70">no marks lost anywhere. nothing to practise from this paper 🎉</p>
      )}

      <section aria-labelledby="qs-h">
        <h2 id="qs-h" className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">
          question by question
        </h2>
        {anyAi ? <p className="mt-1 text-sm text-white/55">questions marked &ldquo;AI-made&rdquo; were written by the AI for your paper.</p> : null}
        <ol className="mt-4 grid gap-3">
          {result.items.map((item) => (
            <li key={item.key}>
              <article className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5" aria-label={`question ${item.number}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h3 className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">q{item.number}</h3>
                  {item.aiMade ? <span className="rounded-full bg-[var(--color-c4)] px-2 py-0.5 text-[11px] font-bold text-black">AI-made</span> : null}
                  {item.kind === "mcq" ? <span className="label text-white/45">multiple choice</span> : null}
                  {item.needsLook ? <span className="rounded-full border border-[var(--color-c1)]/50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--color-c1)]">needs a second look</span> : null}
                  {item.corrected ? <span className="rounded-full border border-[var(--color-c5)]/50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--color-c5)]">corrected</span> : null}
                  <span className="ml-auto font-display text-2xl font-extrabold tracking-[-0.03em]" style={{ color: tone(item.awarded, item.max) }}>
                    {fmt(item.awarded)}/{item.max}
                  </span>
                </div>

                <ul className="mt-3 grid gap-3">
                  {item.parts.map((p, idx) => (
                    <li key={idx} className={cn("grid gap-1.5", item.parts.length > 1 && "border-t border-white/10 pt-3")}>
                      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                        {p.label ? <span className="font-mono text-white/55">{p.label}</span> : null}
                        {item.parts.length > 1 || p.label ? (
                          <span className="font-semibold" style={{ color: tone(p.awarded, p.max) }}>
                            {fmt(p.awarded)}/{p.max}
                          </span>
                        ) : null}
                        {p.awarded !== p.aiAwarded ? <span className="text-white/50">(the AI gave {fmt(p.aiAwarded)})</span> : null}
                        {p.confidence === "low" ? <span className="text-[var(--color-c1)]">· not sure</span> : null}
                      </p>
                      <p className="text-sm leading-relaxed text-white/75">{p.reason}</p>
                      <MarkBox
                        id={id}
                        item={item}
                        partIndex={idx}
                        onSaved={(_, value) => applyCorrection(item.key, idx, value)}
                      />
                    </li>
                  ))}
                </ul>

                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer py-2.5 text-white/55 underline-offset-4 hover:text-white hover:underline">what we read{item.legibility === "poor" ? " (hard to read)" : item.legibility === "partly" ? " (partly readable)" : ""}</summary>
                  <p className="mt-2 whitespace-pre-wrap rounded-xl bg-white/[0.04] px-3 py-2 text-white/75">{item.answer || "nothing found for this question"}</p>
                </details>
              </article>
            </li>
          ))}
        </ol>
      </section>

      {result.unplaced.length > 0 ? (
        <section aria-labelledby="un-h" className="rounded-3xl border border-white/10 p-5">
          <h2 id="un-h" className="font-display text-xl font-extrabold lowercase tracking-[-0.03em]">
            things we read but couldn&apos;t match to a question
          </h2>
          <ul className="mt-2 grid gap-1 text-sm text-white/65">
            {result.unplaced.map((u, i) => (
              <li key={i}>
                <span className="font-mono text-white/45">
                  {u.question}
                  {u.part ? ` ${u.part}` : ""}:
                </span>{" "}
                {u.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="no-print grid gap-3 border-t border-white/10 pt-6">
        <p className="text-sm text-white/55">
          {photosKept ? "your photos are being deleted now, and never kept longer than 7 days. " : "your photos are already deleted. "}
          the marks and what we read stay in your account until you delete them.
        </p>
        <DeleteEverything id={id} />
      </footer>
      <p className="hidden text-xs print:block">AI estimate, not an official mark. Marked by PapaWiz with an AI marker on {date}.</p>
    </div>
  );
}
