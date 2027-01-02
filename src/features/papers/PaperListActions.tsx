"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deletePaper, duplicatePaper } from "./actions";

const OFFLINE = "couldn't reach papawiz. check your internet and try again.";

/** Duplicate and delete (with a confirm step) for one paper. */
export function PaperListActions({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const btn = "min-h-11 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors disabled:opacity-50";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {confirming ? (
        <>
          <span className="text-sm text-white/70">delete &ldquo;{title}&rdquo; for good?</span>
          <button
            type="button"
            disabled={pending}
            className={`${btn} bg-[var(--color-c3)] text-black`}
            onClick={() =>
              start(async () => {
                setError(null);
                try {
                  const res = await deletePaper(id);
                  if (!res.ok) setError(res.message ?? "couldn't delete it.");
                  setConfirming(false);
                  router.refresh();
                } catch (e) {
                  unstable_rethrow(e);
                  setError(OFFLINE);
                }
              })
            }
          >
            yes, delete
          </button>
          <button type="button" className={`${btn} text-white/70 hover:bg-white/5`} onClick={() => setConfirming(false)}>
            keep it
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={pending}
            className={`${btn} border border-white/15 text-white/80 hover:border-white/40`}
            onClick={() =>
              start(async () => {
                setError(null);
                try {
                  const res = await duplicatePaper(id);
                  if (res && !res.ok) setError(res.message);
                } catch (e) {
                  unstable_rethrow(e);
                  setError(OFFLINE);
                }
              })
            }
          >
            duplicate
          </button>
          <button type="button" className={`${btn} text-white/60 hover:bg-white/5 hover:text-[var(--color-c3)]`} onClick={() => setConfirming(true)} aria-label={`delete ${title}`}>
            delete
          </button>
        </>
      )}
      {error ? (
        <span role="alert" className="text-sm text-[var(--color-c3)]">
          {error}
        </span>
      ) : null}
    </div>
  );
}
