/** Dates and sizes as people in Bangladesh read them. Safe in server and client code. */

const TZ = "Asia/Dhaka";

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: TZ,
});

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "20 Dec 2026" (Dhaka time). */
export function formatDate(value: string | Date | null | undefined, empty = "never"): string {
  const d = toDate(value);
  return d ? dateFmt.format(d).toLowerCase() : empty;
}

/** "20 Dec 2026, 3:05 pm" (Dhaka time). */
export function formatDateTime(value: string | Date | null | undefined, empty = "never"): string {
  const d = toDate(value);
  return d ? dateTimeFmt.format(d).toLowerCase() : empty;
}

/** Whole days from now until a date (0 when it has passed). */
export function daysUntil(value: string | Date | null | undefined, now = new Date()): number {
  const d = toDate(value);
  if (!d) return 0;
  return Math.max(0, Math.ceil((d.getTime() - now.getTime()) / 86_400_000));
}

/** "12.3 MB" style sizes (1 KB = 1024 bytes). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  const shown = n >= 100 || i === 0 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, "");
  return `${shown} ${units[i]}`;
}
