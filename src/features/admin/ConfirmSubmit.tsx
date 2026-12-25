"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

/** For actions that take something away from a person: the first press asks, the second one does it. */
export function ConfirmSubmit({ label, question, yes, pendingLabel }: { label: string; question: string; yes: string; pendingLabel: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-white/75">{question}</span>
      <SubmitButton variant="danger" size="sm" pendingLabel={pendingLabel}>
        {yes}
      </SubmitButton>
      <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setAsking(false)}>
        keep it
      </button>
    </div>
  );
}
