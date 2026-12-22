"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteSubmissionAction } from "./actions";

/** Two-step delete: the photos (if any are left), the marks and what was read, all of it. */
export function DeleteEverything({ id, label = "delete everything", after = "/check", quiet = false }: { id: string; label?: string; after?: string; quiet?: boolean }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const btn = "inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors disabled:opacity-50";

  async function go() {
    setBusy(true);
    setError(null);
    const res = await deleteSubmissionAction(id).catch(() => ({ ok: false as const, error: "couldn't reach the server. try again." }));
    if (res.ok) {
      router.replace(after);
      router.refresh();
      return;
    }
    setError(res.error);
    setBusy(false);
  }

  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      {confirm ? (
        <>
          <span className="text-sm text-white/70">remove the photos, the marks and everything we read, for good?</span>
          <button type="button" disabled={busy} onClick={go} className={`${btn} bg-[var(--color-c3)] text-black`}>
            {busy ? "deleting…" : "yes, delete it all"}
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirm(false)} className={`${btn} text-white/70 hover:bg-white/5`}>
            keep it
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className={`${btn} ${quiet ? "text-white/60 hover:bg-white/5" : "border border-white/20 text-white hover:bg-white/10"}`}>
          {label}
        </button>
      )}
      {error ? (
        <p role="alert" className="basis-full text-sm text-[#ffb3b3]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
