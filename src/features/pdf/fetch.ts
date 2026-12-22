import "server-only";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { msCropAsset } from "./scheme-crop";
import { cropAsset, isSafeStoragePath, type RenderAsset, type RenderItem } from "./types";

const BUCKET = "question-assets";
const MAX_BYTES = 12 * 1024 * 1024;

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

export function cropUrl(path: string): string {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

async function fetchOnce(url: string): Promise<Uint8Array | null> {
  const res = await fetch(url, { cache: "force-cache", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  return buf.byteLength > 0 && buf.byteLength <= MAX_BYTES ? buf : null;
}

async function fetchAsset(asset: RenderAsset | null): Promise<Uint8Array | null> {
  if (!asset || !isSafeStoragePath(asset.path)) return null;
  const url = cropUrl(asset.path);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const bytes = await fetchOnce(url);
      if (bytes) return bytes;
    } catch {
      // retry once
    }
  }
  return null;
}

/** The crop PDF of every item (null when missing or unreachable), six at a time, one retry. */
export function fetchCrops(items: readonly RenderItem[]): Promise<Array<Uint8Array | null>> {
  return mapLimit(items, 6, (item) => fetchAsset(cropAsset(item)));
}

/** The real mark scheme rows (vector pictures) of every item: null when it has none or they can't be reached. */
export function fetchMsCrops(items: readonly RenderItem[]): Promise<Array<Uint8Array | null>> {
  return mapLimit(items, 6, (item) => fetchAsset(msCropAsset(item)));
}
