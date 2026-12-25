"use client";

import { useActionState, useRef, type ReactNode } from "react";
import type { ActionState } from "@/lib/action-state";
import { useKeepFields } from "@/lib/use-keep-fields";

type Action = (prev: ActionState, form: FormData) => Promise<ActionState>;

/** A small form for one admin action, with its own success / error line underneath. */
export function ActionForm({ action, children, className }: { action: Action; children: ReactNode; className?: string }) {
  const [state, formAction] = useActionState(action, {} as ActionState);
  const form = useRef<HTMLFormElement>(null);
  useKeepFields(form);
  return (
    <form ref={form} action={formAction} className={className}>
      {children}
      {state.error ? (
        <p role="alert" className="mt-2 basis-full text-[13px] leading-snug text-danger">
          {state.error}
        </p>
      ) : null}
      {state.message ? (
        <p role="status" className="mt-2 basis-full text-[13px] font-semibold text-success">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
