import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { USER_ASSETS_BUCKET } from "@/features/pdf/branding";
import { assetPaths, isOwnAssetPath, parseSettings, type TemplateRow } from "./types";

type DbRow = { id: string; name: string; is_default: boolean | null; settings: unknown; updated_at: string };

export function toRow(r: DbRow): TemplateRow {
  return { id: r.id, name: r.name, is_default: Boolean(r.is_default), settings: parseSettings(r.settings), updated_at: r.updated_at };
}

export const TEMPLATE_COLUMNS = "id, name, is_default, settings, updated_at";

/** The signed-in user's templates, default first then newest. Throws on a database error. */
export async function loadTemplates(supabase: SupabaseClient, userId: string): Promise<TemplateRow[]> {
  const { data, error } = await supabase
    .from("paper_templates")
    .select(TEMPLATE_COLUMNS)
    .eq("owner_user_id", userId)
    .order("is_default", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);
  return ((data ?? []) as DbRow[]).map(toRow);
}

/** Short-lived links so the editor can show the user's private pictures. Missing files simply have no link. */
export async function signAssetUrls(supabase: SupabaseClient, userId: string, templates: readonly TemplateRow[]): Promise<Record<string, string>> {
  const paths = [...new Set(templates.flatMap((t) => assetPaths(t.settings)))].filter((p) => isOwnAssetPath(p, userId));
  if (paths.length === 0) return {};
  try {
    const { data } = await supabase.storage.from(USER_ASSETS_BUCKET).createSignedUrls(paths, 60 * 60);
    const out: Record<string, string> = {};
    for (const r of data ?? []) if (r.path && r.signedUrl && !r.error) out[r.path] = r.signedUrl;
    return out;
  } catch {
    return {};
  }
}

/**
 * Deletes the user's uploaded pictures that no template uses any more. Files younger than an hour are kept: they may
 * be waiting in an editor that hasn't saved yet. Best effort; never throws.
 */
export async function removeUnusedAssets(supabase: SupabaseClient, userId: string): Promise<void> {
  try {
    const bucket = supabase.storage.from(USER_ASSETS_BUCKET);
    const [{ data: files }, templates] = await Promise.all([bucket.list(userId, { limit: 200 }), loadTemplates(supabase, userId)]);
    const used = new Set(templates.flatMap((t) => assetPaths(t.settings)));
    const stale = (files ?? [])
      .filter((f) => f.name && f.created_at && Date.now() - new Date(f.created_at).getTime() > 60 * 60 * 1000)
      .map((f) => `${userId}/${f.name}`)
      .filter((p) => !used.has(p));
    if (stale.length > 0) await bucket.remove(stale);
  } catch {
    // clean-up is a nicety
  }
}
