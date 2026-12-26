/** Fetching a paper's bytes from where it is stored, to be streamed on by our own route. */
import { DRIVE_ID } from "./drive";

export const MAX_PDF_BYTES = 40 * 1024 * 1024;

export type PdfSource =
  | { ok: true; body: ReadableStream<Uint8Array>; version: string | null }
  | { ok: false; status: 404 | 502; reason: string };

type Options = { fetcher?: typeof fetch; timeoutMs?: number; maxBytes?: number };

const fail = (status: 404 | 502, reason: string): PdfSource => ({ ok: false, status, reason });

const UNAVAILABLE = "this PDF couldn't be fetched just now. try again in a minute.";
const NOT_SHARED = "Google Drive won't hand over this file. it may no longer be shared, or it has been opened too often today.";
const TOO_BIG = "this PDF is too big to open here.";

const isGoogleFileHost = (url: URL) =>
  url.protocol === "https:" && /^(drive\.google\.com|drive\.usercontent\.google\.com|docs\.google\.com|[a-z0-9-]+\.googleusercontent\.com)$/.test(url.hostname);

/** A Drive file shared as "anyone with the link", from Drive's download address (no key needed). */
export async function openDrivePdf(id: string, opts: Options = {}): Promise<PdfSource> {
  if (!DRIVE_ID.test(id)) return fail(404, "file not found");
  return openPdf(new URL(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`), isGoogleFileHost, NOT_SHARED, opts);
}

/** A file in our own storage, from a signed address made with the reader's session. */
export async function openStoredPdf(signedUrl: string, opts: Options = {}): Promise<PdfSource> {
  const start = new URL(signedUrl);
  return openPdf(start, (url) => url.origin === start.origin, UNAVAILABLE, opts);
}

/** Something that changes when the file does, from what the store says about it. Null: it says nothing. */
function versionOf(headers: Headers): string | null {
  const mark = headers.get("etag") ?? headers.get("x-goog-hash") ?? headers.get("last-modified");
  return mark ? `${mark}|${headers.get("content-length") ?? ""}` : null;
}

async function openPdf(start: URL, allowed: (url: URL) => boolean, refused: string, opts: Options): Promise<PdfSource> {
  const fetcher = opts.fetcher ?? fetch;
  const max = opts.maxBytes ?? MAX_PDF_BYTES;
  const abort = new AbortController();
  // Only until the first bytes are in: a large paper on a slow line may take longer than this to finish.
  const timer = setTimeout(() => abort.abort(), opts.timeoutMs ?? 15_000);
  const drop = (status: 404 | 502, reason: string) => {
    abort.abort();
    return fail(status, reason);
  };

  try {
    let url = start;
    let res: Response | null = null;
    for (let hop = 0; hop < 5 && !res; hop++) {
      if (!allowed(url)) return drop(502, refused);
      const r = await fetcher(url.href, { cache: "no-store", redirect: "manual", signal: abort.signal });
      const location = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (!location) res = r;
      else {
        void r.body?.cancel().catch(() => {});
        url = new URL(location, url);
      }
    }
    if (!res) return drop(502, UNAVAILABLE);
    if (res.status === 404) return drop(404, "this file is no longer there.");
    if (res.status === 401 || res.status === 403) return drop(502, refused);
    if (res.status !== 200 || !res.body) return drop(502, UNAVAILABLE);
    // Drive labels PDFs application/octet-stream, so the first bytes decide. HTML is its "no" page.
    if (/text\/html/i.test(res.headers.get("content-type") ?? "")) return drop(502, refused);
    if (Number(res.headers.get("content-length")) > max) return drop(502, TOO_BIG);

    const reader = res.body.getReader();
    const head: Uint8Array[] = [];
    let seen = 0;
    while (seen < 5) {
      const { done, value } = await reader.read();
      if (done) break;
      head.push(value);
      seen += value.byteLength;
    }
    const start5 = Buffer.concat(head).subarray(0, 5).toString("latin1");
    if (start5 !== "%PDF-") return drop(502, /^\s*(<|$)/.test(start5) ? refused : "this file isn't a PDF.");
    if (seen > max) return drop(502, TOO_BIG);

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of head) controller.enqueue(chunk);
      },
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) return controller.close();
        seen += value.byteLength;
        if (seen > max) {
          abort.abort();
          return controller.error(new Error("PDF over the size limit"));
        }
        controller.enqueue(value);
      },
      cancel() {
        abort.abort();
      },
    });
    return { ok: true, body, version: versionOf(res.headers) };
  } catch {
    return drop(502, UNAVAILABLE);
  } finally {
    clearTimeout(timer);
  }
}
