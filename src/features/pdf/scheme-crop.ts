/**
 * The real mark scheme rows of a question, cut out as vector pictures (question_assets kind "mark_scheme_crop").
 * One PDF page per segment, holding the table without the question column, the header row or the page margins.
 * Pure: this file only reads and checks the asset's meta; ./scheme-draw.ts draws it.
 */
import type { RenderAsset, RenderItem } from "./types";

export const MS_CROP_KIND = "mark_scheme_crop";

export type MsRow = { label: string; y0: number; y1: number };
export type MsSegment = { w: number; h: number; rows: MsRow[] };
export type MsMeta = {
  layout: "cambridge" | "edexcel";
  font: "sans" | "serif";
  /** Column names as printed in the crop (without "Question"). */
  headers: string[];
  /** x of every vertical rule in crop points, left to right (headers.length + 1 values). */
  cols: number[];
  segments: MsSegment[];
};

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The item's mark scheme crop asset (a PDF), if it has one. */
export function msCropAsset(item: Pick<RenderItem, "assets">): RenderAsset | null {
  return item.assets.find((a) => a.kind === MS_CROP_KIND && typeof a.path === "string" && a.path && (a.mime === "application/pdf" || a.path.toLowerCase().endsWith(".pdf"))) ?? null;
}

/** Check the meta of a crop; null when it can't be trusted (then the stored text is used instead). */
export function readMsMeta(meta: unknown): MsMeta | null {
  try {
    if (typeof meta !== "object" || meta === null) return null;
    const m = meta as Record<string, unknown>;
    if (m.v !== 1) return null;
    const headers = Array.isArray(m.headers) ? m.headers.filter((h): h is string => typeof h === "string").map((h) => h.trim().slice(0, 40)) : [];
    const cols = Array.isArray(m.cols) ? m.cols.filter(num) : [];
    if (headers.length < 1 || headers.length > 6 || cols.length !== headers.length + 1) return null;
    for (let i = 1; i < cols.length; i++) if (cols[i]! <= cols[i - 1]!) return null;
    if (!Array.isArray(m.segments) || m.segments.length === 0 || m.segments.length > 12) return null;
    const segments: MsSegment[] = [];
    for (const raw of m.segments) {
      if (typeof raw !== "object" || raw === null) return null;
      const s = raw as Record<string, unknown>;
      if (!num(s.w) || !num(s.h) || s.w < 40 || s.h < 8 || s.w > 3000 || s.h > 3000 || !Array.isArray(s.rows)) return null;
      const rows: MsRow[] = [];
      for (const r of s.rows) {
        if (typeof r !== "object" || r === null) return null;
        const o = r as Record<string, unknown>;
        if (!num(o.y0) || !num(o.y1) || o.y1 <= o.y0) return null;
        rows.push({ label: typeof o.label === "string" ? o.label.trim().slice(0, 24) : "", y0: Math.max(0, o.y0), y1: Math.min(s.h, o.y1) });
      }
      segments.push({ w: s.w, h: s.h, rows });
    }
    return {
      layout: m.layout === "edexcel" ? "edexcel" : "cambridge",
      font: m.font === "serif" ? "serif" : "sans",
      headers,
      cols,
      segments,
    };
  } catch {
    return null;
  }
}

/** Assumed size of the text inside a crop, in points: used to keep the scaled text legible. */
export const CROP_TEXT_SIZE: Record<MsMeta["layout"], number> = { cambridge: 10.5, edexcel: 10 };
/** Smallest text size (after scaling) before a question moves to a landscape page. */
export const MIN_TEXT_PT = 7.5;
