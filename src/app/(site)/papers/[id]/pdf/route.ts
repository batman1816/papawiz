import { z } from "zod";
import { getAccount, getUser, hasEntitlement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchCrops } from "@/features/pdf/fetch";
import { buildPaperPdf } from "@/features/pdf/render";
import { fileStem } from "@/features/pdf/text";
import type { RenderData } from "@/features/pdf/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Query = z.object({
  copy: z.enum(["student", "teacher", "markscheme"]).default("student"),
  download: z.enum(["0", "1"]).default("0"),
});

function plain(status: number, message: string) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.guid().safeParse(id).success) return plain(404, "paper not found");

  const user = await getUser();
  if (!user) {
    const url = new URL(request.url);
    const next = `/papers/${id}`;
    return Response.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, url.origin), 303);
  }

  const url = new URL(request.url);
  const query = Query.safeParse({ copy: url.searchParams.get("copy") ?? undefined, download: url.searchParams.get("download") ?? undefined });
  if (!query.success) return plain(400, "bad request");
  const copy = query.data.copy;
  const download = query.data.download === "1";

  const supabase = await createClient();
  const [{ data, error }, account] = await Promise.all([supabase.rpc("paper_render_data", { p_paper: id }), getAccount()]);
  if (error) return plain(500, "couldn't load this paper. try again in a moment.");
  const render = data as RenderData | null;
  if (!render || render.paper.user_id !== user.id) return plain(404, "paper not found");
  if (render.items.length === 0) return plain(409, "this paper has no questions yet.");

  const watermark = !hasEntitlement(account, "pdf.no_platform_watermark");
  const institution =
    hasEntitlement(account, "pdf.custom_branding") && account?.profile?.institution?.trim() ? account.profile.institution.trim() : null;

  // The standalone mark scheme has no question crops: skip the downloads.
  const crops = copy === "markscheme" ? render.items.map(() => null) : await fetchCrops(render.items);
  let bytes: Uint8Array;
  try {
    bytes = await buildPaperPdf(render, { watermark, institution, copy, crops, siteHost: "papawiz.vercel.app" });
  } catch {
    return plain(500, "couldn't build the pdf. try again in a moment.");
  }

  if (download && copy === "student") {
    // Feeds "avoid questions I've used". Never block the download on it.
    await supabase.rpc("record_question_usage", { p_paper: id }).then(
      () => undefined,
      () => undefined,
    );
  }

  const suffix = copy === "teacher" ? "-teacher-copy" : copy === "markscheme" ? "-mark-scheme" : "";
  const stem = `${fileStem(render.paper.title)}${suffix}`;
  const body = new Blob([bytes as BlobPart], { type: "application/pdf" });
  return new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${stem}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
