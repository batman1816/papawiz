import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { MegaHeader } from "@/components/ui/mega-header";
import { Notice } from "@/components/ui/misc";
import { PREMIUM_FEATURES } from "@/features/billing/Plans";
import { PendingRequestCard } from "@/features/billing/PendingRequestCard";
import { UpgradeForm } from "@/features/billing/UpgradeForm";
import { payableMethods } from "@/features/billing/money";
import { getAccount, requireUser } from "@/lib/auth";
import { daysUntil, formatDate } from "@/lib/format-date";
import { getPublicSettings } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Get Premium" };

export default async function UpgradePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  await requireUser("/upgrade");
  const [account, settings] = await Promise.all([getAccount(), getPublicSettings()]);
  const methods = payableMethods(settings.payment.methods);
  const sub = account?.subscription;
  const premiumUntil = sub && sub.plan === "premium" ? sub.period_end : null;
  const isPremium = Boolean(sub && sub.plan === "premium");
  const pending = account?.pending_request ?? null;
  const period = first(sp.period) === "yearly" ? "yearly" : "monthly";

  // The latest decision in the last two weeks, so a rejected request isn't a mystery (RLS: own rows only).
  const supabase = await createClient();
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data: lastRows } = await supabase
    .from("subscription_requests")
    .select("status,review_note,reviewed_at,transaction_ref")
    .in("status", ["rejected"])
    .gte("reviewed_at", since)
    .order("reviewed_at", { ascending: false })
    .limit(1);
  const rejected = (lastRows?.[0] ?? null) as { review_note: string | null; reviewed_at: string; transaction_ref: string } | null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6 md:py-20">
      <MegaHeader label="go premium ✨" title={isPremium ? "add time." : "upgrade."} sticker="gem" tone="c4">
        {isPremium
          ? "pay again to stack more premium on the end of what you have."
          : "no watermark + your school's name on every paper. pay by bKash, Nagad or bank, we switch it on by hand."}
      </MegaHeader>

      <div className="mt-10 space-y-4">
        {first(sp.sent) ? (
          <Notice tone="success" role="status" title="request sent ✅">
            we&apos;ll check your payment and switch premium on, usually within a day.
          </Notice>
        ) : null}
        {first(sp.canceled) ? (
          <Notice tone="neutral" role="status">
            request canceled. send a new one whenever you&apos;re ready.
          </Notice>
        ) : null}
        {!account ? (
          <Notice tone="danger" role="alert">
            we couldn&apos;t load your account just now. refresh the page in a minute.
          </Notice>
        ) : null}
        {rejected && !pending ? (
          <Notice tone="warn" title="your last request wasn't approved">
            transaction ID <span className="font-mono">{rejected.transaction_ref}</span>, checked on{" "}
            {formatDate(rejected.reviewed_at)}.
            {rejected.review_note ? ` our note: “${rejected.review_note}”` : ""} double-check it and send again, or{" "}
            <Link href="/contact?topic=billing" className="underline underline-offset-4">
              message us
            </Link>
            .
          </Notice>
        ) : null}
        {isPremium ? (
          <Notice tone="success" title="premium is on 💜">
            {premiumUntil
              ? `it runs until ${formatDate(premiumUntil)} (${daysUntil(premiumUntil)} days left). anything you pay now starts when that ends.`
              : "it's lifetime premium, so there's nothing to pay. enjoy 🎉"}
          </Notice>
        ) : null}
      </div>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <div className="min-w-0">
          {pending ? (
            <PendingRequestCard request={pending} methods={settings.payment.methods} />
          ) : methods.length === 0 ? (
            <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-7 sm:p-9">
              <p className="label text-c1">almost ready</p>
              <h2 className="mt-2 font-display text-4xl font-extrabold lowercase tracking-[-0.05em]">payments open soon</h2>
              <p className="mt-3 max-w-lg text-white/75">
                we&apos;re setting up bKash, Nagad and bank payments right now. want premium today? message us and we&apos;ll
                sort it out by hand.
              </p>
              <ButtonLink href="/contact?topic=billing" size="lg" className="mt-6">
                message us →
              </ButtonLink>
            </section>
          ) : account ? (
            <UpgradeForm
              prices={settings.prices}
              methods={methods}
              instructions={settings.payment.instructions}
              defaultPeriod={period}
              extending={isPremium}
            />
          ) : null}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24">
          <div className="rounded-3xl bg-c4 p-6 text-black">
            <p className="label">premium gets you</p>
            <ul className="mt-4 space-y-2.5">
              {PREMIUM_FEATURES.map((f) => (
                <li key={f.text} className={f.soon ? "flex gap-2.5 text-black/60" : "flex gap-2.5"}>
                  <span aria-hidden="true">{f.soon ? "⏳" : "✨"}</span>
                  <span>
                    {f.text}
                    {f.soon ? " (soon)" : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
            <p className="label text-white/45">how it works</p>
            <ol className="mt-4 space-y-3 text-white/80">
              <li className="flex gap-3">
                <span className="font-display font-extrabold text-c1">1</span> send the money from your phone or bank.
              </li>
              <li className="flex gap-3">
                <span className="font-display font-extrabold text-c2">2</span> type the transaction ID here.
              </li>
              <li className="flex gap-3">
                <span className="font-display font-extrabold text-c6">3</span> we check it and switch premium on. usually within a day.
              </li>
            </ol>
            <p className="mt-5 text-sm text-white/55">
              no auto-renew, ever. see{" "}
              <Link href="/pricing" className="text-c6 underline underline-offset-4">
                pricing
              </Link>{" "}
              and{" "}
              <Link href="/refunds" className="text-c6 underline underline-offset-4">
                refunds
              </Link>
              . stuck?{" "}
              <Link href="/contact?topic=billing" className="text-c6 underline underline-offset-4">
                message us
              </Link>
              .
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
