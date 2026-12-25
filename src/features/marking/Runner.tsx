"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { markStepAction, startMarkingAction } from "./actions";
import { DeleteEverything } from "./DeleteEverything";
import type { MarkingProgress } from "./types";

const primary = "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[var(--color-c6)] px-7 text-[15px] font-semibold text-black transition-colors hover:bg-[var(--color-accent-ink)] disabled:pointer-events-none disabled:opacity-40";

const LOST: MarkingProgress = {
  state: "error",
  message: "lost the connection, or the server was slow. nothing is lost: press try again and it carries on where it stopped.",
  phase: "idle",
  readDone: 0,
  readTotal: 0,
  markDone: 0,
  markTotal: 0,
  canRetry: true,
};

const PHASE_TEXT = { idle: "ready", reading: "reading your pages…", marking: "marking against the mark scheme…", finishing: "adding it up…" } as const;

/**
 * Runs the marking one server call at a time (read up to 4 photos, mark up to 8 questions, finish), so no call is long.
 * Pressing the button again after an error carries on: finished reading is not repeated.
 */
export function Runner({ id, status, error, autoStart }: { id: string; status: "uploading" | "marking" | "failed"; error: string | null; autoStart: boolean }) {
  const router = useRouter();
  const [progress, setProgress] = useState<MarkingProgress | null>(null);
  const [running, setRunning] = useState(false);
  const alive = useRef(true);
  const started = useRef(false);
  const cancel = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancel.current = true;
    };
  }, []);

  const run = useCallback(async () => {
    cancel.current = false;
    setRunning(true);
    setProgress(null);
    let p: MarkingProgress;
    try {
      p = await startMarkingAction(id);
      if (alive.current) setProgress(p);
      for (let i = 0; i < 60 && p.state === "working" && !cancel.current; i++) {
        p = await markStepAction(id);
        if (alive.current) setProgress(p);
      }
    } catch {
      p = LOST;
      if (alive.current) setProgress(p);
    }
    if (!alive.current) return;
    setRunning(false);
    if (p.state === "done") {
      router.replace(`/check/${id}`);
      router.refresh();
    }
  }, [id, router]);

  useEffect(() => {
    if (autoStart && !started.current) {
      started.current = true;
      void run();
    }
  }, [autoStart, run]);

  const total = progress ? progress.readTotal + progress.markTotal + 1 : 0;
  const done = progress ? progress.readDone + progress.markDone : 0;
  const pct = total > 0 ? Math.min(Math.round((done / total) * 100), 96) : 0;
  const failedText = !progress && status === "failed" ? (error ?? "it didn't finish last time.") : null;
  const blocked = progress && (progress.state === "not_premium" || progress.state === "out_of_credits" || progress.state === "not_configured");
  const label = status === "uploading" && !progress ? "mark it" : progress || status === "failed" ? "try again" : "carry on";

  return (
    <section aria-labelledby="run-h" className="grid max-w-2xl gap-5">
      <h2 id="run-h" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
        {running ? "marking your paper" : progress?.state === "error" || failedText ? "that didn't finish" : "ready to mark"}
      </h2>

      {running || (progress && progress.state === "working") ? (
        <div>
          <div role="progressbar" aria-label="marking progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={progress ? PHASE_TEXT[progress.phase] : "starting"} className="h-3 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-[var(--color-c6)] transition-[width] duration-500" style={{ width: `${Math.max(pct, 5)}%` }} />
          </div>
          <p className="mt-3 flex items-center gap-2 text-sm text-white/75" role="status">
            <Spinner /> {progress ? PHASE_TEXT[progress.phase] : "starting…"}
          </p>
          <p className="mt-1 text-[13px] text-white/45">this takes a minute or two. keep this tab open. good time to sharpen a pencil.</p>
        </div>
      ) : null}

      {!running && progress && progress.state !== "working" && progress.state !== "done" ? (
        <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm leading-relaxed text-[#ffb3b3]">
          {progress.message}{" "}
          {progress.state === "not_premium" ? (
            <Link href="/pricing" className="font-semibold text-[var(--color-c6)] underline underline-offset-4">
              see premium →
            </Link>
          ) : null}
        </p>
      ) : null}
      {failedText && !running ? (
        <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm leading-relaxed text-[#ffb3b3]">
          {failedText} your photos are still here, so you can try again.
        </p>
      ) : null}
      {!progress && !failedText && !running ? (
        <p className="text-[15px] text-white/70">
          your photos are up. marking one paper costs 3 ai credits (given back if it fails). the ai can be wrong, so you can fix any mark afterwards.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {progress && progress.state !== "working" && !progress.canRetry ? null : blocked ? null : (
          <button type="button" className={primary} disabled={running} onClick={() => void run()}>
            {running ? (
              <>
                <Spinner /> working…
              </>
            ) : (
              label
            )}
          </button>
        )}
        <DeleteEverything id={id} label="delete this check" after="/check" quiet />
      </div>
    </section>
  );
}
