"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { generateSolutionsAction, solutionsStatusAction } from "@/features/ai/actions";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { MESSAGES, percentDone, progressLabel, runGeneration, skippedLabel, solvable, type SolutionsProgress } from "./solutions";

const btn = "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-40";

/**
 * "worked solutions (AI)": how many questions have one, how many can't be solved from text, and a
 * button that generates the rest in batches. `questionKey` changes when the paper's questions do
 * (swap, reroll), so the counts are re-read. `onChange` reports how many solutions exist (for the
 * teacher-copy hint) and fires after generation so the preview can refresh.
 */
export function SolutionsPanel({ paperId, questionKey, onChange }: { paperId: string; questionKey: string; onChange: (have: number, generated: boolean) => void }) {
  const [status, setStatus] = useState<SolutionsProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const cancel = useRef(false);
  const alive = useRef(true);
  const generateRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const wasRunning = useRef(false);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const apply = useCallback((p: SolutionsProgress, generated = false) => {
    if (!alive.current) return;
    setStatus(p);
    onChangeRef.current(p.state === "not_premium" ? 0 : p.have, generated);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancel.current = true;
    };
  }, []);

  // Read the counts on mount and whenever the paper's questions change (never during a run).
  useEffect(() => {
    if (wasRunning.current || running) return;
    let stale = false;
    solutionsStatusAction(paperId)
      .then((p) => !stale && apply(p))
      .catch(() => !stale && apply({ state: "error", message: "couldn't check the solutions. refresh and try again.", total: 0, have: 0, skippedFigure: 0, failed: 0, remaining: 0, creditsLeft: null }));
    return () => {
      stale = true;
    };
  }, [paperId, questionKey, apply]);

  // Keyboard users: focus follows the button that replaces the one they pressed.
  useEffect(() => {
    if (running) stopRef.current?.focus();
    else if (wasRunning.current) generateRef.current?.focus();
    wasRunning.current = running;
  }, [running]);

  async function generate() {
    cancel.current = false;
    setStopping(false);
    setNote(null);
    setRunning(true);
    const { last, cancelled } = await runGeneration({
      generate: () => generateSolutionsAction(paperId),
      onProgress: (p) => alive.current && setStatus(p),
      isCancelled: () => cancel.current,
    });
    if (!alive.current) return;
    // Re-read the real counts (no AI call), then refresh the preview.
    let fresh: SolutionsProgress | null = null;
    try {
      fresh = await solutionsStatusAction(paperId);
    } catch {
      fresh = null;
    }
    // Keep an error or credits message the status call doesn't repeat.
    const final = fresh ? (last && last.state !== "working" && last.state !== "done" ? { ...fresh, state: last.state, message: last.message } : fresh) : last;
    if (final) apply(final, true);
    if (cancelled) setNote("stopped. what's done is saved.");
    setStopping(false);
    setRunning(false);
  }

  const s = status;
  const nothing = !s;
  const blocked = s?.state === "not_premium" || s?.state === "not_configured";
  const left = s ? s.remaining : 0;
  const todo = s ? solvable(s) : 0;

  return (
    <section aria-labelledby="solutions-h" className="basis-full border-t border-white/10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id="solutions-h" className="font-display text-lg font-extrabold lowercase tracking-[-0.03em]">
          worked solutions <span className="rounded-full bg-[var(--color-c4)] px-2 py-0.5 align-middle text-[11px] font-bold tracking-normal text-black">AI</span>
        </h2>
        {s && !blocked && s.creditsLeft !== null ? <p className="label text-white/40">{s.creditsLeft} credits left this month</p> : null}
      </div>

      {nothing ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-white/50" role="status">
          <Spinner /> checking…
        </p>
      ) : s.state === "not_premium" ? (
        <p className="mt-2 text-sm text-white/70">
          {MESSAGES.upsell}{" "}
          <Link href="/pricing" className="font-semibold text-[var(--color-c6)] underline underline-offset-4 hover:text-[var(--color-accent-ink)]">
            see premium →
          </Link>
        </p>
      ) : s.state === "not_configured" ? (
        <p className="mt-2 text-sm text-white/70">{MESSAGES.notConfigured}</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-white/75">
            <span className="font-semibold text-white">
              {s.have} of {todo}
            </span>{" "}
            solvable question{todo === 1 ? " has" : "s have"} a worked solution
            {left > 0 ? <> · {left} left</> : null}
            {s.failed > 0 && !running ? <> · {s.failed} didn&apos;t work last time, we&apos;ll retry</> : null}
          </p>
          {s.skippedFigure > 0 ? <p className="mt-1 text-[13px] text-white/50">{skippedLabel(s.skippedFigure)}</p> : null}
          {todo === 0 && s.total > 0 ? <p className="mt-1 text-[13px] text-white/50">every question here needs its diagram, so there&apos;s nothing to generate.</p> : null}

          {running ? (
            <div className="mt-3">
              <div
                role="progressbar"
                aria-label="worked solutions progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percentDone(s)}
                aria-valuetext={progressLabel(s)}
                className="h-2 overflow-hidden rounded-full bg-white/10"
              >
                <div className="h-full rounded-full bg-[var(--color-c4)] transition-[width] duration-500" style={{ width: `${Math.max(4, percentDone(s))}%` }} />
              </div>
              <p className="mt-2 text-sm text-white/70">
                writing solutions… {progressLabel(s)}
                {stopping ? " · stopping after this batch" : ""}
              </p>
            </div>
          ) : null}
        </>
      )}

      {/* Screen readers hear progress, finished runs and errors here. */}
      <div aria-live="polite" role="status" className="min-h-0">
        {s && s.state === "out_of_credits" ? <p className="mt-2 rounded-2xl border border-[var(--color-c1)]/30 bg-[var(--color-c1)]/[0.07] px-3.5 py-2.5 text-sm text-[var(--color-c1)]">{MESSAGES.outOfCredits}</p> : null}
        {s && s.state === "error" ? (
          <p role="alert" className="mt-2 rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-3.5 py-2.5 text-sm text-[#ffb3b3]">
            {s.message || "something went wrong making the solutions. try again."}
          </p>
        ) : null}
        {!running && s && s.state === "done" && s.remaining === 0 && s.have > 0 ? <p className="mt-2 text-sm text-[var(--color-c2)]">all solved ✓ they&apos;re in the teacher copy.</p> : null}
        {note ? <p className="mt-2 text-sm text-white/60">{note}</p> : null}
        {running && s ? <span className="sr-only">{progressLabel(s)}</span> : null}
      </div>

      {s && !blocked && todo > 0 && (running || left > 0) ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            ref={generateRef}
            type="button"
            disabled={running || left === 0 || s.state === "out_of_credits"}
            onClick={generate}
            className={cn(btn, "h-10 bg-[var(--color-c4)] px-4 text-sm text-black hover:-translate-y-0.5")}
          >
            {running ? <Spinner /> : <span aria-hidden="true">✨</span>} {s.have > 0 ? "generate the rest" : "generate solutions"}
          </button>
          {running ? (
            <button
              ref={stopRef}
              type="button"
              disabled={stopping}
              onClick={() => {
                cancel.current = true;
                setStopping(true);
              }}
              className={cn(btn, "h-10 border border-white/20 px-4 text-sm hover:bg-white/10")}
            >
              stop
            </button>
          ) : null}
          <p className="text-[13px] text-white/45">AI can slip up, so check them before handing out. only the teacher copy gets them.</p>
        </div>
      ) : null}
    </section>
  );
}
