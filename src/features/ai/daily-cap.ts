/** The site-wide daily AI allowance (app_settings 'ai.daily_requests'). Pure helpers, shared by the admin page, its action and tests. */

export const DAILY_CAP_KEY = "ai.daily_requests";
export const DAILY_CAP_MAX = 5000;

/** A whole number from 0 to 5000, or an error sentence. */
export function parseDailyCap(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, error: "type a number from 0 to 5000." };
  if (!/^\d{1,5}$/.test(raw.trim())) return { ok: false, error: "use a whole number from 0 to 5000." };
  const n = Number(raw.trim());
  if (n > DAILY_CAP_MAX) return { ok: false, error: "the most is 5000 a day." };
  return { ok: true, value: n };
}

/** The stored value (a json number, or a numeric string) as a number, else null (no cap set). */
export function readDailyCap(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

/** Same weights as the database (ai_calls_today): a solution is 1 call, anything else 2. */
export function callsUsed(kinds: Array<string | null | undefined>): number {
  return kinds.reduce<number>((sum, k) => sum + (k === "solution" ? 1 : 2), 0);
}
