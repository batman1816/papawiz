import "server-only";
import { readPicture } from "@/features/pictures/read";
import { msCropAsset } from "./scheme-crop";
import { cropAsset, isSafeStoragePath, type RenderAsset, type RenderItem } from "./types";

/** Run `fn` over `items` with at most `limit` in flight; results keep the input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}

async function fetchAsset(asset: RenderAsset | null): Promise<Uint8Array | null> {
  return asset && isSafeStoragePath(asset.path) ? readPicture(asset.path) : null;
}

/** The crop PDF of every item (null when missing or unreachable), six at a time. */
export function fetchCrops(items: readonly RenderItem[]): Promise<Array<Uint8Array | null>> {
  return mapLimit(items, 6, (item) => fetchAsset(cropAsset(item)));
}

/** The real mark scheme rows (vector pictures) of every item: null when it has none or they can't be reached. */
export function fetchMsCrops(items: readonly RenderItem[]): Promise<Array<Uint8Array | null>> {
  return mapLimit(items, 6, (item) => fetchAsset(msCropAsset(item)));
}
