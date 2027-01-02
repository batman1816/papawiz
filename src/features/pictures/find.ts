/** Getting one picture out of a pack on Google Drive, or from the old storage. Pure apart from `fetch`. */
import { DRIVE_ID } from "@/features/library/drive";

/** Which packs hold it (the same pack on more than one Drive), and which bytes of them it is. */
export type Place = { drive_ids: string[]; start: number; size: number };
type Options = { old: string; fetcher?: typeof fetch; timeoutMs?: number };

const MAX_BYTES = 12 * 1024 * 1024;
const isPdf = (b: Uint8Array) => b.byteLength > 5 && Buffer.from(b.subarray(0, 5)).toString("latin1") === "%PDF-";

/** Exactly the bytes asked for, or null: a "no" page, a whole pack or a cut answer never counts as a picture. */
async function fromPack(driveId: string, place: Place, fetcher: typeof fetch, timeoutMs: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const last = place.start + place.size - 1;
  const res = await fetcher(`https://drive.usercontent.google.com/download?id=${driveId}&export=download&confirm=t`, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Range: `bytes=${place.start}-${last}`, "Accept-Encoding": "identity" },
  });
  if (res.status !== 206 || !res.headers.get("content-range")?.startsWith(`bytes ${place.start}-${last}/`)) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.byteLength === place.size && isPdf(bytes) ? bytes : null;
}

async function fromOldStorage(url: string, fetcher: typeof fetch, timeoutMs: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const res = await fetcher(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok || Number(res.headers.get("content-length")) > MAX_BYTES) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.byteLength <= MAX_BYTES && isPdf(bytes) ? bytes : null;
}

/** Every Drive that has the pack, each twice, then the old storage. */
export async function findPicture(path: string, place: Place | null, opts: Options): Promise<Uint8Array<ArrayBuffer> | null> {
  const fetcher = opts.fetcher ?? fetch;
  const wait = opts.timeoutMs ?? 7_000;
  const drives = place && place.start >= 0 && place.size > 0 && place.size <= MAX_BYTES ? place.drive_ids.filter((d) => DRIVE_ID.test(d)) : [];
  for (const d of [...drives, ...drives]) {
    const bytes = await fromPack(d, place!, fetcher, wait).catch(() => null);
    if (bytes) return bytes;
  }
  for (let tries = 0; tries < 2; tries++) {
    const bytes = await fromOldStorage(opts.old, fetcher, 2 * wait).catch(() => null);
    if (bytes) return bytes;
  }
  return null;
}
