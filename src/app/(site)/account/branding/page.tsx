import type { Metadata } from "next";
import Link from "next/link";
import { MegaHeader } from "@/components/ui/mega-header";
import { Notice } from "@/components/ui/misc";
import { TemplateStudio } from "@/features/branding/TemplateStudio";
import { loadTemplates, signAssetUrls } from "@/features/branding/data";
import type { TemplateRow } from "@/features/branding/types";
import { getAccount, hasEntitlement, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Branding" };
export const dynamic = "force-dynamic";

export default async function BrandingPage() {
  const user = await requireUser("/account/branding");
  const account = await getAccount();
  const premium = hasEntitlement(account, "pdf.custom_branding") || hasEntitlement(account, "pdf.custom_watermark");

  let templates: TemplateRow[] = [];
  let urls: Record<string, string> = {};
  let loadFailed = false;
  if (premium) {
    const supabase = await createClient();
    try {
      templates = await loadTemplates(supabase, user.id);
      urls = await signAssetUrls(supabase, user.id, templates);
    } catch {
      loadFailed = true;
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6 md:py-20">
      <MegaHeader label="premium" title="branding" sticker="sparkles" tone="c4" size="md">
        put your school on every paper: logo, watermark, header, footer and cover. save a few looks and pick one per paper.
      </MegaHeader>
      <p className="mt-4 text-sm">
        <Link href="/account" className="text-accent underline-offset-4 hover:underline">
          back to your account
        </Link>
      </p>
      <div className="mt-8 space-y-6">
        {loadFailed ? (
          <Notice tone="danger" role="alert">
            we couldn&apos;t load your templates just now. refresh in a minute.
          </Notice>
        ) : (
          <TemplateStudio userId={user.id} premium={premium} initialTemplates={templates} initialUrls={urls} profileInstitution={account?.profile?.institution?.trim() ?? ""} />
        )}
        <p className="text-[12.5px] text-faint">
          free papers always carry the small papawiz watermark and footer line. premium removes them, and your own branding goes on top of that.
        </p>
      </div>
    </div>
  );
}
