"use client";

import { useActionState } from "react";
import { Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionState } from "@/lib/action-state";
import { claimAdminAction } from "./actions";

export function ClaimForm() {
  const [state, action] = useActionState(claimAdminAction, {} as ActionState);
  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error ? (
        <Notice tone="danger" role="alert">
          {state.error}
        </Notice>
      ) : null}
      <Field label="one-time code" htmlFor="code" hint="it works once, and only while there's no admin yet.">
        <Input id="code" name="code" required autoComplete="one-time-code" spellCheck={false} className="font-mono" />
      </Field>
      <SubmitButton className="w-full" pendingLabel="checking…">
        claim admin →
      </SubmitButton>
    </form>
  );
}
