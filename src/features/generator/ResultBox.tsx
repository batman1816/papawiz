"use client";

import type { BuildResponse } from "./actions";
import type { Fix } from "./shortfall";

/** What came back when a paper could not be made as asked: why, fixes that take one press, or keep the short one. */
export function ResultBox({ result, pending, onFix, onKeep, onAdjust }: { result: BuildResponse; pending: boolean; onFix: (f: Fix) => void; onKeep: (seed: number) => void; onAdjust: () => void }) {
  if (result.status !== "short") {
    return <div role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-[15px] text-[#ffb3b3]">{result.message}</div>;
  }
  const empty = result.questionCount === 0;
  const q = (n: number) => `${n} ${n === 1 ? "question" : "questions"}`;
  return (
    <div className="rounded-3xl border border-[var(--color-c1)]/40 bg-[#14120a] p-5 md:p-6">
      <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">
        {empty ? "we can't make this one yet 😅" : result.askedQuestions !== null ? `close: ${q(result.questionCount)} of ${result.askedQuestions}` : `close: ${result.totalMarks} of ${result.targetMarks} marks`}
      </p>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-white/80 marker:text-[var(--color-c1)]">
        {result.problems.map((p) => (
          <li key={p.text}>{p.text}</li>
        ))}
      </ul>
      {result.fixes.length > 0 ? (
        <>
          <p className="mt-5 text-sm font-semibold text-white/75">fix it with one press</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {result.fixes.map((f) => (
              <button key={f.kind} type="button" disabled={pending} onClick={() => onFix(f)} className="min-h-11 rounded-full bg-[var(--color-c1)] px-4 py-2 text-sm font-semibold text-black transition-transform hover:-translate-y-0.5 disabled:opacity-50">{f.label}</button>
            ))}
          </div>
        </>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4">
        {result.canKeep ? (
          <button type="button" disabled={pending} onClick={() => onKeep(result.seed)} className="min-h-11 rounded-full border border-white/20 px-4 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50">
            keep it anyway ({result.totalMarks} marks, {q(result.questionCount)})
          </button>
        ) : null}
        <button type="button" onClick={onAdjust} className="min-h-11 rounded-full px-4 py-2 text-sm font-semibold text-white/75 hover:bg-white/5 hover:text-white">change my settings</button>
      </div>
    </div>
  );
}
