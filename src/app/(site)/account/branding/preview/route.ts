import { z } from "zod";
import { getAccount, getUser, hasEntitlement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ownAssetsOnly, parseSettings } from "@/features/branding/types";
import { resolveBranding } from "@/features/branding/resolve";
import { sampleCrops, sampleData } from "@/features/branding/sample";
import { loadBranding } from "@/features/pdf/branding";
import { buildPaperPdf } from "@/features/pdf/render";
import { PDF_COPIES } from "@/features/pdf/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const Body = z.object({
  settings: z.unknown(),
  kind: z.enum(["exam", "worksheet"]).default("exam"),
  copy: z.enum(PDF_COPIES).default("student"),
});

function plain(status: number, message: string) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
}

/** A sample paper printed with the (unsaved) settings from the editor. Same rules as a real paper. */
export async function POST(request: Request) {
  const user = await getUser();
  if (!user) return plain(401, "sign in first.");
  const raw = await request.text();
  if (raw.length > 40_000) return plain(413, "that template is too big.");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return plain(400, "bad request");
  }
  const body = Body.safeParse(json);
  if (!body.success) return plain(400, "bad request");

  const account = await getAccount();
  if (!hasEntitlement(account, "pdf.custom_branding") && !hasEntitlement(account, "pdf.custom_watermark")) {
    return plain(403, "previewing your own branding is a premium thing.");
  }

  const settings = ownAssetsOnly(parseSettings(body.data.settings), user.id);
  const plan = resolveBranding(account?.entitlements ?? [], settings);
  const supabase = await createClient();
  const { kind, copy } = body.data;
  const data = sampleData(kind, user.id);
  const institution = plan.custom ? plan.settings.institution.trim() || account?.profile?.institution?.trim() || null : null;
  try {
    const [crops, branding] = await Promise.all([
      copy === "markscheme" ? Promise.resolve(data.items.map(() => null)) : sampleCrops(data.items.length),
      loadBranding(supabase.storage, user.id, plan).catch(() => ({ plan, logo: null, watermarkImage: null })),
    ]);
    const bytes = await buildPaperPdf(data, {
      watermark: !hasEntitlement(account, "pdf.no_platform_watermark"),
      institution,
      copy,
      crops,
      siteHost: "papawiz.vercel.app",
      branding,
    });
    return new Response(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="branding-preview.pdf"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return plain(500, "couldn't build the preview. try again in a moment.");
  }
}
