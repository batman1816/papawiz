import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { getAiCredits } from "@/features/account/credits";
import { AiHelpCard, LatestPapers, MoreCard, PlanCard, type LatestPaper } from "@/features/account/HubParts";
import { displayName, firstWord } from "@/features/account/tools";
import { PendingRequestCard } from "@/features/billing/PendingRequestCard";
import { Head } from "@/features/generator/Head";
import { getAccount, isStaff, requireUser } from "@/lib/auth";
import { getPublicSettings } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser("/account");
  const supabase = await createClient();
  const [account, settings, credits, latest] = await Promise.all([
    getAccount(),
    getPublicSettings(),
    getAiCredits(),
    supabase
      .from("generated_papers")
      .select("id, title, total_marks, created_at")
      .eq("user_id", user.id) // only my own, even if the account is staff
      .order("created_at", { ascending: false })
      .limit(3),
  ]);
  const hasName = Boolean(account?.profile?.display_name?.trim());

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 md:px-6">
      <Head tight small label={hasName ? "my account" : "welcome back"} color="var(--color-c2)" title={hasName ? `hey ${firstWord(displayName(account, user.email))}` : "my account"} sticker="wave" actions={<ButtonLink href="/generate" size="lg">make a paper <span aria-hidden="true">✨</span></ButtonLink>} />

      <div className="mb-4 space-y-3 empty:hidden">
        {first(sp.updated) === "password" ? (
          <Notice tone="success" role="status">password changed ✅ use the new one next time you sign in.</Notice>
        ) : null}
        {first(sp.canceled) ? (
          <Notice tone="neutral" role="status">premium request canceled.</Notice>
        ) : null}
        {!account ? (
          <Notice tone="danger" role="alert">we couldn&apos;t load your account details just now. refresh in a minute.</Notice>
        ) : null}
        {account?.pending_request ? <PendingRequestCard request={account.pending_request} methods={settings.payment.methods} back="/account" compact /> : null}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <LatestPapers papers={latest.error ? null : ((latest.data ?? []) as LatestPaper[])} />
        <AiHelpCard account={account} />
        <PlanCard account={account} credits={credits} />
        <MoreCard account={account} staff={isStaff(account)} />
      </div>
    </div>
  );
}
