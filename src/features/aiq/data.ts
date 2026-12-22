import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toListItem } from "./parse";
import type { AiqListItem } from "./types";

/** The caller's AI questions (newest first, up to 300) with their syllabus and the papers that use them. */
export async function loadMyQuestions(supabase: SupabaseClient): Promise<AiqListItem[]> {
  const { data, error } = await supabase.rpc("ai_my_questions");
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []).filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null).map(toListItem);
}

export type SourceCandidate = { id: string; number: string; marks: number; year: number | null; series: string | null; paper: string | null; variant: string | null; preview: string };
export type SourcePage = { total: number; items: SourceCandidate[] };

export const SOURCE_PAGE_SIZE = 12;

/** Premium only (the database says 42501 to everybody else): approved, figure-free questions with a short preview. */
export async function loadSourceCandidates(supabase: SupabaseClient, versionId: string, nodeId: string | null, page: number): Promise<SourcePage> {
  const { data, error } = await supabase.rpc("ai_source_candidates", {
    p_version: versionId,
    p_node: nodeId,
    p_limit: SOURCE_PAGE_SIZE,
    p_offset: Math.max(0, page) * SOURCE_PAGE_SIZE,
  });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  const d = (data ?? {}) as { total?: unknown; items?: unknown };
  const items = (Array.isArray(d.items) ? d.items : []).map((r) => {
    const o = r as Record<string, unknown>;
    return {
      id: String(o.id ?? ""),
      number: String(o.number ?? ""),
      marks: Number(o.marks ?? 0),
      year: typeof o.year === "number" ? o.year : null,
      series: typeof o.series === "string" ? o.series : null,
      paper: typeof o.paper === "string" ? o.paper : null,
      variant: typeof o.variant === "string" ? o.variant : null,
      preview: String(o.preview ?? ""),
    };
  });
  return { total: Number(d.total ?? 0), items: items.filter((i) => i.id) };
}
