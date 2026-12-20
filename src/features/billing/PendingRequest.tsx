"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionState } from "@/lib/action-state";
import { cancelPremiumRequestAction } from "./actions";

/** "cancel request" with its own error line. */
export function CancelRequestForm({ requestId, back = "/upgrade" }: { requestId: string; back?: "/upgrade" | "/account" }) {
  const [state, action] = useActionState(cancelPremiumRequestAction, {} as ActionState);
  return (
    <form action={action}>
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="back" value={back} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="canceling…">
        cancel request
      </SubmitButton>
      {state.error ? (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
