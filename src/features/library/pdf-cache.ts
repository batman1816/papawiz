/**
 * Who may keep a copy of a paper, and for how long. Pure header decisions for the PDF route.
 *
 * Vercel's CDN stores a copy under the address alone (cookies are not part of the key), so only a file that a visitor
 * without an account may open gets the CDN headers. Errors never get them.
 * https://vercel.com/docs/caching/cdn-cache
 */
import { createHash } from "node:crypto";

/** How long the CDN may answer without asking the database again. Edits made outside the app show after at most this. */
export const CDN_SECONDS = 300;
/** Browser: fresh for this long, then it asks again and gets a 304 if the file is the same. */
export const BROWSER_SECONDS = 300;
/** Without a way to tell that a file is unchanged, asking again would download it again: keep it longer. */
export const BROWSER_SECONDS_UNVERSIONED = 3600;
/** `updateTag("library")` in the admin actions deletes the CDN copies that carry this tag. */
export const PDF_CACHE_TAG = "library";

/**
 * The one address of a paper, or null when the request already uses it. The CDN keeps a copy per address, query and capital
 * letters included, so without this every ?x=1, ?x=2 (or the ?fbclid= on a shared link) fetches the whole PDF from the
 * store again. Next takes its own routing parameters out before a route sees the query, so this can't go in circles.
 */
export function pdfAddress(id: string, query: URLSearchParams): string | null {
  const download = query.get("download") === "1" ? "download=1" : "";
  if (id === id.toLowerCase() && query.toString() === download) return null;
  return `/past-papers/file/${id.toLowerCase()}/pdf${download && `?${download}`}`;
}

/** A tag for exactly this answer, or null when the store gave nothing that changes with the file. */
export function pdfEtag(version: string | null, ...parts: string[]): string | null {
  if (!version) return null;
  return `"${createHash("sha256").update(JSON.stringify([version, ...parts])).digest("base64url").slice(0, 27)}"`;
}

/** If-None-Match compares weakly (RFC 9110 13.1.2). */
export function etagMatches(ifNoneMatch: string | null, etag: string | null): boolean {
  if (!ifNoneMatch || !etag) return false;
  return ifNoneMatch.split(",").some((t) => t.trim().replace(/^W\//, "") === etag);
}

/** `shared`: a visitor who is not signed in may open this file. */
export function pdfCacheHeaders({ shared, etag }: { shared: boolean; etag: string | null }): Record<string, string> {
  const age = etag ? BROWSER_SECONDS : BROWSER_SECONDS_UNVERSIONED;
  return {
    "Cache-Control": `${shared ? "public" : "private"}, max-age=${age}`,
    ...(etag && { ETag: etag }),
    // no stale-while-revalidate and no stale-if-error: both would hand out a paper after it was taken down
    ...(shared && { "Vercel-CDN-Cache-Control": `max-age=${CDN_SECONDS}`, "Vercel-Cache-Tag": PDF_CACHE_TAG }),
  };
}
