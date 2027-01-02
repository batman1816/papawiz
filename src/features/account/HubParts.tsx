import { DownloadLink } from "@/components/ui/download-link";
import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { ENTITLEMENT_WORDS } from "@/features/billing/money";
import { formatDate } from "@/features/papers/format";
import type { Account } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { daysUntil } from "@/lib/format-date";
import { AI_TOOLS, canUse, creditsView, hasAi, isPremiumAccount, type AiCredits } from "./tools";

const card = "rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6";
const heading = "font-display text-2xl font-extrabold lowercase tracking-[-0.04em]";

/** Credits left this month as a number and a bar, plus today's shared allowance. For accounts that may use AI. */
export function CreditsMeter({ credits, onColor = false }: { credits: AiCredits | null; onColor?: boolean }) {
  const v = creditsView(credits, true);
  const quiet = onColor ? "text-black/75" : "text-white/65";
  return (
    <div>
      <p className="font-semibold">AI credits: {v.headline}</p>
      {v.percentUsed !== null && v.limit !== null ? (
        <>
          <div
            role="meter"
            aria-label="AI credits used this month"
            aria-valuemin={0}
            aria-valuemax={v.limit}
            aria-valuenow={v.used}
            aria-valuetext={`${v.used} of ${v.limit} used`}
            className={cn("mt-2 h-2.5 overflow-hidden rounded-full", onColor ? "bg-black/20" : "bg-white/10")}
          >
            <div className={cn("h-full rounded-full", onColor ? "bg-black" : "bg-c6")} style={{ width: `${Math.max(v.percentUsed, v.used > 0 ? 3 : 0)}%` }} />
          </div>
          <p className={cn("mt-1.5 text-sm", quiet)}>{v.used} used of {v.limit} this month. they reset on the 1st.</p>
        </>
      ) : null}
      {v.today ? <p className={cn("mt-1 text-sm", quiet)}>{v.today}.</p> : null}
    </div>
  );
}

/** The plan and its AI credits in one card, with one button. */
export function PlanCard({ account, credits }: { account: Account | null; credits: AiCredits | null }) {
  const premium = isPremiumAccount(account);
  const end = account?.subscription?.period_end ?? null;
  const perks = (account?.entitlements ?? []).map((k) => ENTITLEMENT_WORDS[k]?.text ?? k);
  return (
    <section aria-labelledby="plan-title" className={cn("flex flex-col rounded-3xl p-5 sm:p-6", premium ? "bg-c4 text-black" : "border border-white/10 bg-[#0d0d0d]")}>
      <h2 id="plan-title" className={heading}>{premium ? "premium plan ✨" : "free plan"}</h2>
      <p className={cn("mt-1 text-[15px]", premium ? "font-semibold" : "text-white/70")}>
        {premium ? (end ? `until ${formatDate(end)}, ${daysUntil(end)} days left` : "lifetime: it never ends 🎉") : "unlimited papers. PDFs carry a small papawiz watermark."}
      </p>
      <div className="mt-4">
        {hasAi(account) ? <CreditsMeter credits={credits} onColor={premium} /> : <p className="text-[15px] text-white/70">premium removes the watermark and adds AI help and your own branding.</p>}
      </div>
      {perks.length > 0 ? (
        <details className="group mt-3 text-sm">
          <summary className="flex min-h-10 list-none items-center gap-2 font-semibold underline underline-offset-4">what your plan includes</summary>
          <ul className="list-disc space-y-1 pb-2 pl-5">
            {perks.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="mt-auto pt-5">
        {premium ? (
          <Link href="/upgrade" className="inline-flex h-11 items-center rounded-full bg-black px-5 text-sm font-bold text-white transition-transform hover:-translate-y-0.5">add more time</Link>
        ) : (
          <ButtonLink href="/upgrade" variant="secondary">get premium</ButtonLink>
        )}
      </div>
    </section>
  );
}

export type LatestPaper = { id: string; title: string; total_marks: number; created_at: string };

/** The newest papers with the two things people come back for: open and download. `papers` is null when they could not be loaded. */
export function LatestPapers({ papers }: { papers: LatestPaper[] | null }) {
  return (
    <section aria-labelledby="latest-title" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="latest-title" className={heading}>latest papers</h2>
        {papers && papers.length > 0 ? (
          <Link href="/papers" className="inline-flex min-h-11 items-center text-sm font-semibold text-c6 underline underline-offset-4">see all my papers</Link>
        ) : null}
      </div>
      {papers === null ? (
        <p role="alert" className="mt-3 text-[15px] text-[#ffb3b3]">we couldn&apos;t load your papers just now. refresh in a moment.</p>
      ) : papers.length === 0 ? (
        <p className="mt-3 text-[15px] text-white/65">no papers yet. it&apos;s a bit quiet in here 👻 press make a paper and your first one shows up.</p>
      ) : (
        <ul className="mt-2 divide-y divide-white/10">
          {papers.map((p) => (
            <li key={p.id} className="flex flex-col gap-3 py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-semibold">{p.title}</p>
                <p className="text-sm text-white/60">{p.total_marks} marks · {formatDate(p.created_at)}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <ButtonLink href={`/papers/${p.id}`} variant="white" aria-label={`open ${p.title}`}>open</ButtonLink>
                <DownloadLink href={`/papers/${p.id}/pdf?copy=student&download=1`} className={buttonClass("secondary")} aria-label={`download ${p.title} as a PDF`}>download</DownloadLink>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A list of links, one line each. */
export function LinkList({ children }: { children: ReactNode }) {
  return <ul className="mt-2 divide-y divide-white/10">{children}</ul>;
}

export function LinkRow({ href, title, text, tag }: { href: string; title: string; text: string; tag?: string }) {
  return (
    <li>
      <Link href={href} className="group flex min-h-14 items-center justify-between gap-4 py-3">
        <span className="min-w-0">
          <span className="font-semibold group-hover:underline group-hover:underline-offset-4">{title}</span>
          {tag ? <span className="ml-2 rounded-full bg-c4 px-2 py-0.5 text-xs font-semibold text-black">{tag}</span> : null}
          <span className="block text-sm text-white/60">{text}</span>
        </span>
        <span aria-hidden="true" className="text-white/60">→</span>
      </Link>
    </li>
  );
}

const SHORT: Record<(typeof AI_TOOLS)[number]["key"], string> = {
  check: "from photos of your finished paper",
  solve: "step by step, for one of your papers",
  similar: "new ones that test the same skill",
};

/** AI help in three lines. The full explanation is on /ai. */
export function AiHelpCard({ account }: { account: Account | null }) {
  return (
    <section id="ai" aria-labelledby="ai-title" className={cn(card, "scroll-mt-24")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ai-title" className={heading}>AI help</h2>
        <Link href="/ai" className="inline-flex min-h-11 items-center text-sm font-semibold text-c6 underline underline-offset-4">how it works</Link>
      </div>
      <LinkList>
        {AI_TOOLS.map((t) => (
          <LinkRow key={t.key} href={t.href} title={t.title} text={SHORT[t.key]} tag={canUse(account, t.feature) ? undefined : "premium"} />
        ))}
      </LinkList>
    </section>
  );
}

export function MoreCard({ account, staff }: { account: Account | null; staff: boolean }) {
  return (
    <section aria-labelledby="more-title" className={card}>
      <h2 id="more-title" className={heading}>your details</h2>
      <LinkList>
        <LinkRow href="/account/branding" title="branding" text="your school's name and logo on your papers" tag={canUse(account, "pdf.custom_branding") ? undefined : "premium"} />
        <LinkRow href="/account/settings" title="settings" text="name, password, sign out" />
        {staff ? <LinkRow href="/admin" title="admin" text={`you're ${(account?.roles ?? []).map((r) => r.replace("_", " ")).join(" + ")}`} /> : null}
      </LinkList>
    </section>
  );
}
