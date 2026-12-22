"use client";

import { useId, useState, useTransition } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { editAiQuestionAction } from "./actions";
import type { AiqListItem, AiqQuestion } from "./types";

const field =
  "w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-[15px] leading-relaxed text-white placeholder:text-white/35 focus:border-[var(--color-c4)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c4)]/15";
const btn = "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-40";

/** Edits the text, the marks, the answers and the mark scheme of one AI question. The labels of its parts stay as they are. */
export function EditForm({ q, onSaved, onCancel }: { q: AiqListItem; onSaved: (q: AiqQuestion) => void; onCancel: () => void }) {
  const uid = useId();
  const [stem, setStem] = useState(q.stem);
  const [parts, setParts] = useState(q.parts.map((p) => ({ ...p, marks: String(p.marks) })));
  const [total, setTotal] = useState(String(q.totalMarks));
  const [answers, setAnswers] = useState(q.answers.map((a) => ({ ...a })));
  const [scheme, setScheme] = useState(q.markScheme.map((m) => ({ ...m, marks: String(m.marks) })));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const sum = parts.reduce((a, p) => a + (Number(p.marks) || 0), 0);
  const marks = parts.length > 0 ? sum : Number(total) || 0;
  const schemeSum = scheme.reduce((a, m) => a + (Number(m.marks) || 0), 0);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await editAiQuestionAction({
        id: q.id,
        stem,
        parts: parts.map((p) => ({ label: p.label, text: p.text, marks: Math.round(Number(p.marks)) })),
        totalMarks: Math.round(Number(total)),
        answers: answers.map((a) => ({ part: a.part, text: a.text })),
        markScheme: scheme.map((m) => ({ part: m.part, text: m.text, marks: Math.round(Number(m.marks) || 0) })),
        basedOn: q.basedOn,
      });
      if (res.ok && res.question) onSaved({ ...res.question, difficulty: q.difficulty });
      else if (!res.ok) setError(res.message);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-label="edit this question">
      <div>
        <label htmlFor={`${uid}-stem`} className="label mb-2 block text-white/55">question</label>
        <textarea id={`${uid}-stem`} rows={4} value={stem} maxLength={6000} onChange={(e) => setStem(e.target.value)} className={field} />
      </div>
      {parts.map((p, i) => (
        <div key={p.label} className="grid gap-3 sm:grid-cols-[1fr_110px]">
          <div>
            <label htmlFor={`${uid}-p${i}`} className="label mb-2 block text-white/55">part ({p.label})</label>
            <textarea id={`${uid}-p${i}`} rows={2} value={p.text} maxLength={2000} onChange={(e) => setParts((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} className={field} />
          </div>
          <div>
            <label htmlFor={`${uid}-pm${i}`} className="label mb-2 block text-white/55">marks</label>
            <input id={`${uid}-pm${i}`} type="number" inputMode="numeric" min={1} max={60} value={p.marks} onChange={(e) => setParts((l) => l.map((x, j) => (j === i ? { ...x, marks: e.target.value } : x)))} className={cn(field, "h-12 py-0")} />
          </div>
        </div>
      ))}
      {parts.length === 0 ? (
        <div className="max-w-[140px]">
          <label htmlFor={`${uid}-total`} className="label mb-2 block text-white/55">marks</label>
          <input id={`${uid}-total`} type="number" inputMode="numeric" min={1} max={60} value={total} onChange={(e) => setTotal(e.target.value)} className={cn(field, "h-12 py-0")} />
        </div>
      ) : null}
      <p className="text-sm text-white/60">worth {marks} mark{marks === 1 ? "" : "s"} in total.</p>

      {answers.length > 0 ? (
        <fieldset className="space-y-3">
          <legend className="label text-white/55">answers</legend>
          {answers.map((a, i) => (
            <div key={i}>
              <label htmlFor={`${uid}-a${i}`} className="mb-1.5 block text-[13px] text-white/50">{a.part ? `part (${a.part})` : "whole question"}</label>
              <input id={`${uid}-a${i}`} value={a.text} maxLength={2000} onChange={(e) => setAnswers((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} className={cn(field, "h-12 py-0")} />
            </div>
          ))}
        </fieldset>
      ) : null}

      {scheme.length > 0 ? (
        <fieldset className="space-y-3">
          <legend className="label text-white/55">mark scheme</legend>
          {scheme.map((m, i) => (
            <div key={i} className="grid gap-3 sm:grid-cols-[1fr_110px]">
              <div>
                <label htmlFor={`${uid}-s${i}`} className="mb-1.5 block text-[13px] text-white/50">{m.part ? `part (${m.part})` : "whole question"}</label>
                <textarea id={`${uid}-s${i}`} rows={2} value={m.text} maxLength={2000} onChange={(e) => setScheme((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} className={field} />
              </div>
              <div>
                <label htmlFor={`${uid}-sm${i}`} className="mb-1.5 block text-[13px] text-white/50">marks</label>
                <input id={`${uid}-sm${i}`} type="number" inputMode="numeric" min={0} max={60} value={m.marks} onChange={(e) => setScheme((l) => l.map((x, j) => (j === i ? { ...x, marks: e.target.value } : x)))} className={cn(field, "h-12 py-0")} />
              </div>
            </div>
          ))}
          {schemeSum !== marks ? <p className="text-[13px] text-[var(--color-c1)]">the mark scheme adds up to {schemeSum} but the question is worth {marks}. fix one of them.</p> : null}
        </fieldset>
      ) : null}

      <p className="text-[13px] text-white/50">after you save, this question counts as &quot;not checked&quot; and its worked solution is dropped, because you changed it.</p>
      <div aria-live="polite">{error ? <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">{error}</p> : null}</div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={cn(btn, "h-11 bg-[var(--color-c6)] px-5 text-sm text-black hover:bg-[var(--color-accent-ink)]")}>
          {pending ? <Spinner /> : null} save changes
        </button>
        <button type="button" disabled={pending} onClick={onCancel} className={cn(btn, "h-11 px-5 text-sm text-white/70 hover:bg-white/10")}>
          cancel
        </button>
      </div>
    </form>
  );
}
