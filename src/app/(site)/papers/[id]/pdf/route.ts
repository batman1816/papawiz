import { z } from "zod";
import { loadBranding } from "@/features/pdf/branding";
import { resolveBranding } from "@/features/branding/resolve";
import { getAccount, getUser, hasEntitlement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchCrops, fetchMsCrops } from "@/features/pdf/fetch";
import { buildPaperPdf } from "@/features/pdf/render";
import { fileStem } from "@/features/pdf/text";
import { parsePdfCopy, type RenderData } from "@/features/pdf/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Query = z.object({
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
  const query = Query.safeParse({ download: url.searchParams.get("download") ?? undefined });
  const copy = parsePdfCopy(url.searchParams.get("copy"));
  if (!query.success || !copy) return plain(400, "bad request");
  const download = query.data.download === "1";

  const supabase = await createClient();
  const [{ data, error }, account] = await Promise.all([supabase.rpc("paper_render_data", { p_paper: id }), getAccount()]);
  if (error) return plain(500, "couldn't load this paper. try again in a moment.");
  const render = data as RenderData | null;
  if (!render || render.paper.user_id !== user.id) return plain(404, "paper not found");
  if (render.items.length === 0) return plain(409, "this paper has no questions yet.");

  // The free platform watermark and footer depend ONLY on this entitlement; a template can't remove them.
  const watermark = !hasEntitlement(account, "pdf.no_platform_watermark");
  // The template (picked, else the owner's default) comes from the database already limited to premium accounts.
  const plan = resolveBranding(account?.entitlements ?? [], (data as { branding?: unknown } | null)?.branding ?? null);
  const institution = plan.custom ? plan.settings.institution.trim() || account?.profile?.institution?.trim() || null : null;

  // The standalone mark scheme has no question crops: skip those downloads. The board's mark scheme rows (pictures)
  // are fetched for the mark scheme and the teacher copy. A missing logo never breaks the pdf.
  const [crops, msCrops, branding] = await Promise.all([
    copy === "markscheme" ? Promise.resolve(render.items.map(() => null)) : fetchCrops(render.items),
    copy === "student" ? Promise.resolve(render.items.map(() => null)) : fetchMsCrops(render.items),
    loadBranding(supabase.storage, user.id, plan).catch(() => ({ plan, logo: null, watermarkImage: null })),
  ]);
  let bytes: Uint8Array;
  try {
    bytes = await buildPaperPdf(render, { watermark, institution, copy, crops, msCrops, siteHost: "papawiz.vercel.app", branding });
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
