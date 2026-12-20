"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { approveAllAction } from "./actions";
import { ActionForm } from "./ActionForm";

/** "Accept all" with a second click to confirm, so one slip can't approve the whole queue. */
export function ApproveAll({ waiting }: { waiting: number }) {
  const [asking, setAsking] = useState(false);
  if (waiting === 0) return null;
  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="rounded-full bg-c2 px-5 py-2.5 text-sm font-semibold text-black transition-transform hover:-translate-y-0.5"
      >
        accept all {waiting}
      </button>
    );
  }
  return (
    <ActionForm action={approveAllAction} className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/15 p-3">
      <input type="hidden" name="confirm" value="yes" />
      <p className="basis-full text-sm text-white/80">
        approve every waiting question that has a crop and a cleared licence? they go straight into students&apos; papers. you can still reject or restore one later.
      </p>
      <SubmitButton pendingLabel="approving…">yes, approve all</SubmitButton>
      <button type="button" onClick={() => setAsking(false)} className="rounded-full px-4 py-2 text-sm text-white/70 hover:bg-white/5">
        cancel
      </button>
    </ActionForm>
  );
}
