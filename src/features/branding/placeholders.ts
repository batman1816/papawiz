import { toWinAnsi } from "@/features/pdf/text";
import { PLACEHOLDERS, type Placeholder } from "./types";

export type PlaceholderContext = Partial<Record<Placeholder, string | number | null | undefined>>;

const KNOWN = new Set<string>(PLACEHOLDERS);

/**
 * Fills {title} {subject} {code} {date} {page} {pages} {institution} (any letter case).
 * Unknown names stay as typed; known ones with no value become empty. Spaces are tidied.
 */
export function fillPlaceholders(template: string, ctx: PlaceholderContext): string {
  return template
    .replace(/\{\s*([A-Za-z]+)\s*\}/g, (whole, name: string) => {
      const key = name.toLowerCase();
      if (!KNOWN.has(key)) return whole;
      const v = ctx[key as Placeholder];
      return v === null || v === undefined ? "" : String(v);
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** "22 Dec 2026" in Bangladesh time. */
export function formatPrintDate(d: Date): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Watermark text as the PDF will print it: standard-font safe, and empty when only "?" would come out (e.g. Bangla). */
export function printableText(s: string): string {
  const t = toWinAnsi(s).replace(/\s+/g, " ").trim();
  return /[^?\s]/.test(t) ? t : "";
}
