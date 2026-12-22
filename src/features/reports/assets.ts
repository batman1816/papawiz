import { SUPABASE_URL } from "@/lib/supabase/config";

export type AssetRef = { kind: string; path: string; mime: string | null };

/** Public URL of a stored question file. Paths come from our own database; each piece is still encoded. */
export function assetUrl(path: string): string {
  return `${SUPABASE_URL}/storage/v1/object/public/question-assets/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** The pictures of a question, split into what is printed for the question and the board's mark scheme. */
export function splitAssets(assets: readonly AssetRef[]): { pictures: AssetRef[]; markScheme: AssetRef | null } {
  return {
    pictures: assets.filter((a) => a.kind !== "mark_scheme_crop"),
    markScheme: assets.find((a) => a.kind === "mark_scheme_crop") ?? null,
  };
}
