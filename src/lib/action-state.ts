import type { z } from "zod";

/** What a form's server action hands back to `useActionState`. */
export type ActionState = {
  /** Short success line, shown in green. */
  message?: string;
  /** Problem with the whole form, shown in red. */
  error?: string;
  /** Problems with single fields, keyed by input name. */
  fieldErrors?: Record<string, string>;
  /** What the person typed, so a refused form doesn't wipe it. */
  values?: Record<string, string>;
};

/** First message per field from a Zod error. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !out[key]) out[key] = issue.message;
  }
  return out;
}

/** Every text value of a form, for echoing back after an error. */
export function formValues(form: FormData, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = form.get(k);
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

type DbError = { code?: string; message?: string } | null | undefined;

/** Messages our own database functions raise on purpose; they are safe and clear to show as-is. */
const PLAIN_MESSAGES = new Set([
  "you already have a request waiting for review",
  "premium is not available",
  "no pending request to cancel",
  "request is not pending",
  "days must be between 1 and 3660",
  "billing period must be monthly or yearly",
  "you can send 5 requests a day",
  "too many messages right now, please try again later",
]);

export const ADMIN_ONLY = "that's admin-only. your account can look, but only an admin can change this.";

/** Turns a Supabase/Postgres error into one short, human sentence. */
export function friendlyDbError(error: DbError, fallback = "something went wrong on our side. try again in a minute."): string {
  if (!error) return fallback;
  const msg = (error.message ?? "").trim();
  if (PLAIN_MESSAGES.has(msg)) return `${msg}.`;
  if (msg === "admins only" || msg.includes("row-level security")) return ADMIN_ONLY;
  if (msg === "staff only") return "that's for the papawiz team only.";
  if (msg === "sign in first" || error.code === "PGRST301") return "your session ran out. sign in again and retry.";
  if (error.code === "42501") return ADMIN_ONLY;
  return fallback;
}
