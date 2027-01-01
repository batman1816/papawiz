import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { getAiCredits } from "@/features/account/credits";
import { CreditsMeter } from "@/features/account/HubParts";
import { AI_TOOLS, canUse, hasAi } from "@/features/account/tools";
import { AI_FAIR_USE, AI_MONTHLY_CREDITS } from "@/features/billing/money";
import { Head } from "@/features/generator/Head";
import { getAccount, getUser } from "@/lib/auth";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "AI help",
  description: "Check your answers from photos, get worked solutions, and get new questions that test the same skill. Part of PapaWiz premium.",
};

const TEXT = { c2: "text-c2", c4: "text-c4", c6: "text-c6" } as const;

export default async function AiPage() {
  const user = await getUser();
  const account = user ? await getAccount() : null;
  const ai = hasAi(account);
  const credits = ai ? await getAiCredits() : null;
  const failed = Boolean(user) && !account;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 md:px-6">
      <Head tight small label="part of premium" color="var(--color-c6)" title="AI help" sticker="brain">
        mark your work, see how it&apos;s done, and practise what you got wrong.
      </Head>

      {failed ? (
        <p role="alert" className="mb-5 rounded-2xl border border-c3/40 bg-c3/10 px-4 py-3 text-[15px] text-[#ffb3b3]">we couldn&apos;t load your account just now, so some buttons may look locked. refresh in a minute.</p>
      ) : null}
      {ai ? (
        <div className="mb-5 max-w-xl rounded-2xl border border-white/10 bg-[#0d0d0d] px-5 py-4">
          <CreditsMeter credits={credits} />
        </div>
      ) : null}

      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {AI_TOOLS.map((t, i) => {
          const locked = Boolean(user) && !canUse(account, t.feature);
          const variant = i === 0 ? "primary" : "secondary"; // one main button a screen
          return (
            <li key={t.key} className="relative flex flex-col rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6">
              <h2 className="max-w-[9ch] pr-2 font-display text-3xl font-extrabold lowercase leading-[0.95] tracking-[-0.045em]">{t.title}</h2>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/stickers/${t.sticker}.png`} alt="" aria-hidden="true" width={64} height={64} className="sticker pointer-events-none absolute right-5 top-5 size-14 rotate-6" />
              <p className="mt-4 text-[15px] leading-relaxed text-white/75">{t.blurb}</p>
              <p className={cn("mb-5 mt-2 text-sm font-semibold", TEXT[t.tone])}>{t.cost}</p>
              <div className="mt-auto">
                {!user ? (
                  <ButtonLink href={`/login?next=${encodeURIComponent(t.href)}`} variant={variant} className="w-full">{t.cta}</ButtonLink>
                ) : locked ? (
                  <ButtonLink href="/upgrade" variant="secondary" className="w-full" aria-label={`unlock with premium: ${t.title}`}>
                    <LockIcon /> unlock with premium
                  </ButtonLink>
                ) : (
                  <ButtonLink href={t.href} variant={variant} className="w-full">{t.cta}</ButtonLink>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!user ? <p className="mt-3 text-sm text-white/60">you sign in first, then come straight back to the tool. using it needs premium.</p> : null}
      {user && !canUse(account, "ai.generate") ? (
        <p className="mt-3 text-sm text-white/60">
          made AI questions before? <Link href="/ai-questions" className="inline-block py-2.5 font-semibold text-c6 underline underline-offset-4">they&apos;re still here</Link>
        </p>
      ) : null}

      <div className="mt-8 grid gap-8 border-t border-white/10 pt-8 md:grid-cols-2">
        <section aria-labelledby="premium-title">
          <h2 id="premium-title" className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">what premium includes</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-white/75 marker:text-c4">
            <li>{AI_MONTHLY_CREDITS} AI credits every month for these three tools</li>
            <li>no papawiz watermark on your PDFs</li>
            <li>your school&apos;s name, logo and cover page on your papers</li>
          </ul>
          <p className="mt-3 text-[15px]">
            <Link href="/pricing" className="inline-block py-2.5 font-semibold text-c6 underline underline-offset-4">see the price</Link>
          </p>
        </section>
        <section aria-labelledby="limits-title">
          <h2 id="limits-title" className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">good to know</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-white/75 marker:text-c1">
            <li>AI can be wrong. check what it says against the mark scheme.</li>
            <li>marks from photos are an estimate, not an official mark.</li>
            <li>{AI_FAIR_USE}</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="2" />
      <path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" />
    </svg>
  );
}
