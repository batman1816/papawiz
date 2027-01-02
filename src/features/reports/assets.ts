import { pictureHref } from "@/features/pictures/address";

export type AssetRef = { kind: string; path: string; mime: string | null };

/** Where the browser gets a stored question file. */
export const assetUrl = pictureHref;

/** The pictures of a question, split into what is printed for the question and the board's mark scheme. */
export function splitAssets(assets: readonly AssetRef[]): { pictures: AssetRef[]; markScheme: AssetRef | null } {
  return {
    pictures: assets.filter((a) => a.kind !== "mark_scheme_crop"),
    markScheme: assets.find((a) => a.kind === "mark_scheme_crop") ?? null,
  };
}
