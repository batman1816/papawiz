import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { MegaHeader } from "@/components/ui/mega-header";
import { Notice } from "@/components/ui/misc";
import { getAiCredits } from "@/features/account/credits";
import { CreditsCard, LatestPapers, ToolCard, type LatestPaper } from "@/features/account/HubParts";
import { TOOLS, canUse, displayName, firstWord, isPremiumAccount } from "@/features/account/tools";
import { PendingRequestCard } from "@/features/billing/PendingRequestCard";
import { ENTITLEMENT_WORDS } from "@/features/billing/money";
import { getAccount, isStaff, requireUser } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { daysUntil, formatDate } from "@/lib/format-date";
import { getPublicSettings } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your account" };

const tool = (key: string) => TOOLS.find((t) => t.key === key)!;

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

  const name = displayName(account, user.email);
  const hasName = Boolean(account?.profile?.display_name?.trim());
  const sub = account?.subscription ?? null;
  const isPremium = isPremiumAccount(account);
  const aiEntitled = canUse(account, "ai.answers") || canUse(account, "ai.generate") || canUse(account, "ai.grading");
  const perks = (account?.entitlements ?? []).map((k) => ENTITLEMENT_WORDS[k]?.text ?? k);
  const papers = (latest.data ?? []) as LatestPaper[];
  const locked = (key: string) => !canUse(account, tool(key).feature);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6 md:py-20">
      <MegaHeader label="your account" title={hasName ? `hey ${firstWord(name)}` : "account"} sticker="wave" tone="c2" size="md">
        what do you want to make today? everything lives here.
      </MegaHeader>

      <nav aria-label="Go to" className="mt-8 flex flex-wrap gap-2.5">
        <ButtonLink href="/generate">new paper ✨</ButtonLink>
        <ButtonLink href="/papers" variant="secondary">my papers</ButtonLink>
        <ButtonLink href="/past-papers" variant="secondary">past papers</ButtonLink>
        <ButtonLink href="/check" variant="secondary">check my paper</ButtonLink>
        <ButtonLink href="/solve" variant="secondary">solve with AI</ButtonLink>
        <ButtonLink href="/ai-questions" variant="secondary">AI questions</ButtonLink>
        <ButtonLink href="/account/settings" variant="secondary">settings</ButtonLink>
      </nav>

      <div className="mt-8 space-y-3">
        {first(sp.updated) === "password" ? (
          <Notice tone="success" role="status">
            password changed ✅ use the new one next time you sign in.
          </Notice>
        ) : null}
        {first(sp.canceled) ? (
          <Notice tone="neutral" role="status">
            premium request canceled.
          </Notice>
        ) : null}
        {!account ? (
          <Notice tone="danger" role="alert">
            we couldn&apos;t load your account details just now. refresh in a minute.
          </Notice>
        ) : null}
      </div>

      <div className="mt-8 grid items-stretch gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="plan-title"
          className={cn("relative overflow-hidden rounded-3xl p-6 sm:p-7", isPremium ? "bg-c4 text-black" : "border border-white/10 bg-[#0d0d0d]")}
        >
          <p className={cn("label", isPremium ? "text-black/70" : "text-white/45")}>your plan</p>
          <h2 id="plan-title" className="mt-2 font-display text-5xl font-extrabold lowercase tracking-[-0.05em]">
            {isPremium ? "premium ✨" : "free"}
          </h2>
          {isPremium ? (
            <p className="mt-2 font-semibold">
              {sub?.period_end ? `until ${formatDate(sub.period_end)} · ${daysUntil(sub.period_end)} days left` : "lifetime: it never ends 🎉"}
            </p>
          ) : (
            <p className="mt-2 text-white/70">unlimited papers. PDFs carry a small papawiz watermark.</p>
          )}
          {perks.length > 0 ? (
            <ul className="mt-4 space-y-1.5">
              {perks.map((p) => (
                <li key={p} className="flex gap-2.5 text-[15px]">
                  <span aria-hidden="true">✅</span>
                  {p}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-5">
            {isPremium ? (
              <Link href="/upgrade" className="inline-flex h-11 items-center rounded-full bg-black px-5 text-sm font-bold text-white transition-transform hover:-translate-y-0.5">
                add more time →
              </Link>
            ) : (
              <ButtonLink href="/upgrade">get premium →</ButtonLink>
            )}
          </div>
        </section>
        <CreditsCard credits={credits} entitled={aiEntitled} />
      </div>

      {account?.pending_request ? (
        <div className="mt-4">
          <PendingRequestCard request={account.pending_request} methods={settings.payment.methods} back="/account" compact />
        </div>
      ) : null}

      <section aria-labelledby="make-title" className="mt-14">
        <p className="label text-c2">make + print</p>
        <h2 id="make-title" className="mega mt-2 text-[clamp(2.2rem,6vw,3.5rem)] text-white">
          papers
        </h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <ToolCard tool={tool("paper")} locked={false} />
          <ToolCard tool={tool("worksheet")} locked={false} />
          <ToolCard tool={tool("papers")} locked={false} />
        </div>
        <div className="mt-4">
          <LatestPapers papers={papers} />
        </div>
      </section>

      <section id="ai" aria-labelledby="ai-title" className="mt-14 scroll-mt-24">
        <p className="label text-c6">premium · 200 credits a month</p>
        <h2 id="ai-title" className="mega mt-2 text-[clamp(2.2rem,6vw,3.5rem)] text-white">
          AI tools
        </h2>
        <p className="mt-3 max-w-2xl text-sm text-white/60">
          AI can be wrong, so always check what it writes. it runs on a shared free AI with monthly credits and a daily limit for the whole site.
        </p>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <ToolCard tool={tool("solve")} locked={locked("solve")} />
          <ToolCard tool={tool("ai-questions")} locked={locked("ai-questions")} />
          <ToolCard tool={tool("check")} locked={locked("check")} />
        </div>
      </section>

      <section aria-labelledby="yours-title" className="mt-14">
        <p className="label text-c4">make it yours</p>
        <h2 id="yours-title" className="mega mt-2 text-[clamp(2.2rem,6vw,3.5rem)] text-white">
          you
        </h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <ToolCard tool={tool("branding")} locked={locked("branding")} />
          <ToolCard tool={tool("settings")} locked={false} />
        </div>
      </section>

      {isStaff(account) ? (
        <section aria-labelledby="staff-title" className="mt-14 rounded-3xl border border-c5/40 bg-c5/10 p-6 sm:p-7">
          <p className="label text-c5">team</p>
          <h2 id="staff-title" className="mt-2 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
            admin area
          </h2>
          <p className="mt-2 text-sm text-white/70">you&apos;re {account?.roles.map((r) => r.replace("_", " ")).join(" + ")}.</p>
          <ButtonLink href="/admin" variant="white" size="sm" className="mt-4">
            open admin →
          </ButtonLink>
        </section>
      ) : null}
    </div>
  );
}
