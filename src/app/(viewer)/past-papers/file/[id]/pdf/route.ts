import { z } from "zod";
import { contentDisposition } from "@/features/library/content-disposition";
import { etagMatches, pdfAddress, pdfCacheHeaders, pdfEtag } from "@/features/library/pdf-cache";
import { openDrivePdf, openStoredPdf, type PdfSource } from "@/features/library/pdf-source";
import { createClient, createPublicClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
// the time covers the whole stream, and a 15 MB paper on a slow phone takes a while
export const maxDuration = 300;

type FileRow = { provider: "gdrive" | "supabase"; drive_id: string | null; storage_path: string | null; file_name: string };

const plain = (status: number, message: string) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });

/**
 * The bytes of one past paper. The database only answers for files this reader may see. Always streamed: Vercel caps
 * other bodies at 4.5 MB. No Content-Length (Next removes it from route handlers); HEAD runs this and drops the body.
 *
 * Caching (pdf-cache.ts): a file a visitor may open is asked for without the reader's session, and Vercel's CDN keeps
 * it for a few minutes (not above 10 MB). Anything only this reader may see stays private. src/proxy.ts skips this
 * route, so no session cookie gets onto a shared copy.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.guid().safeParse(id).success) return plain(404, "file not found");
  const query = new URL(request.url).searchParams;
  const moved = pdfAddress(id, query);
  if (moved) return new Response(null, { status: 308, headers: { Location: moved, "Cache-Control": "public, max-age=300" } });

  // First as a visitor: whatever that finds may be cached for everyone. Only otherwise as the reader (staff preview).
  let supabase: ReturnType<typeof createPublicClient> = createPublicClient();
  let { data, error } = await supabase.rpc("library_file", { p_id: id });
  const shared = !error && Boolean(data);
  if (!error && !data) {
    supabase = await createClient();
    ({ data, error } = await supabase.rpc("library_file", { p_id: id }));
  }
  if (error) return plain(502, "couldn't load this paper. try again in a moment.");
  const file = data as FileRow | null;
  if (!file) return plain(404, "file not found");

  let source: PdfSource;
  if (file.provider === "gdrive" && file.drive_id) {
    source = await openDrivePdf(file.drive_id);
  } else if (file.storage_path) {
    const signed = await supabase.storage.from("past-papers").createSignedUrl(file.storage_path, 60);
    if (!signed.data) return plain(404, "this file is no longer there.");
    source = await openStoredPdf(signed.data.signedUrl);
  } else {
    return plain(404, "file not found");
  }
  if (!source.ok) return plain(source.status, source.reason);

  const disposition = contentDisposition(query.get("download") === "1" ? "attachment" : "inline", file.file_name);
  const etag = pdfEtag(source.version, file.drive_id ?? file.storage_path ?? "", disposition);
  const headers = new Headers({
    ...pdfCacheHeaders({ shared, etag }),
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
  });
  if (etagMatches(request.headers.get("if-none-match"), etag)) {
    await source.body.cancel();
    return new Response(null, { status: 304, headers });
  }
  headers.set("Content-Type", "application/pdf");
  headers.set("Content-Disposition", disposition);
  return new Response(source.body, { headers });
}
