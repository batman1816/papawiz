import type { Metadata } from "next";
import Link from "next/link";
import { MegaHeader } from "@/components/ui/mega-header";
import { PricingPlans } from "@/features/billing/PricingPlans";
import { AI_MONTHLY_CREDITS, payableMethods, taka } from "@/features/billing/money";
import { getAccount, getUser, hasEntitlement } from "@/lib/auth";
import { getPublicSettings } from "@/lib/public-data";

export const metadata: Metadata = {
  title: "Pricing",
  description: "PapaWiz is free for unlimited exam papers. Premium removes the watermark, adds your institution's branding, and gives you AI questions, solutions and photo marking.",
};

export default async function PricingPage() {
  const [user, settings] = await Promise.all([getUser(), getPublicSettings()]);
  const account = user ? await getAccount() : null;
  const premium = account?.subscription?.plan === "premium" || hasEntitlement(account, "pdf.no_platform_watermark");
  const currentPlan = user ? (premium ? "premium" : "free") : null;
  const methods = payableMethods(settings.payment.methods);
  const methodNames = methods.length ? listWords(methods.map((m) => m.name)) : "bKash, Nagad or a bank transfer";

  const faq: { q: string; a: React.ReactNode }[] = [
    {
      q: "how do i pay?",
      a: (
        <>
          no cards. send {taka(settings.prices.premium.monthly)} (a month) or {taka(settings.prices.premium.yearly)} (a year)
          with {methodNames}, then type the transaction ID on the{" "}
          <Link href="/upgrade" className="text-c6 underline underline-offset-4">
            upgrade page
          </Link>
          . we check it by hand and switch premium on, usually within a day.
          {methods.length === 0 ? " (payment details are being set up. until then, message us.)" : null}
        </>
      ),
    },
    {
      q: "does it renew by itself?",
      a: "nope. nothing is ever charged automatically. when your time is up you just pay again if you want more.",
    },
    {
      q: "what happens when premium ends?",
      a: "nothing scary. every paper you made stays saved. new PDFs simply get the papawiz watermark back until you renew.",
    },
    {
      q: "can i get a refund?",
      a: (
        <>
          the rules are on the{" "}
          <Link href="/refunds" className="text-c6 underline underline-offset-4">
            refunds page
          </Link>
          . short version: if something went wrong,{" "}
          <Link href="/contact?topic=billing" className="text-c6 underline underline-offset-4">
            message us
          </Link>{" "}
          and we&apos;ll sort it out.
        </>
      ),
    },
    {
      q: "is the AI unlimited?",
      a: `no. it runs on a shared free AI service, so premium has ${AI_MONTHLY_CREDITS} AI credits a month (one worked solution = 1 credit, a new AI question = 1, checking a solved paper = 3) and the whole site has a daily limit. if today's allowance is used up it comes back at 6am Bangladesh time. AI can be wrong, so always check it.`,
    },
    {
      q: "is free actually free?",
      a: "yes. unlimited papers, every subject we have, no card, no trial timer. the only catch is the small watermark on the PDF.",
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6 md:py-24">
      <MegaHeader label="pricing 💸" title="free. or extra." sticker="money" tone="c4" align="center">
        building papers stays free forever. premium is for teachers and schools who want clean, branded PDFs plus AI help (monthly credits, shared free AI).
      </MegaHeader>

      <div className="mt-14">
        <PricingPlans
          prices={settings.prices}
          freeHref={user ? "/generate" : "/signup"}
          freeLabel={user ? "build a paper ↗" : "start free ↗"}
          currentPlan={currentPlan}
        />
      </div>

      <section aria-labelledby="faq-title" className="mt-24 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <p className="label text-c1">faq</p>
          <h2 id="faq-title" className="mega mt-4 text-[clamp(3rem,8vw,5.5rem)] text-white">
            fair
            <br />
            questions.
          </h2>
          <p className="mt-5 max-w-sm text-white/65">
            still stuck?{" "}
            <Link href="/contact" className="text-c6 underline underline-offset-4">
              message us
            </Link>
            . a real person reads it.
          </p>
        </div>
        <div className="space-y-3">
          {faq.map((item, i) => (
            <details key={item.q} className="group rounded-3xl border border-white/10 bg-[#0d0d0d] open:bg-white/[0.04]" open={i === 0}>
              <summary className="flex items-center justify-between gap-4 px-6 py-5 text-lg font-semibold">
                {item.q}
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-full border border-white/15 text-white/70 transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <div className="px-6 pb-6 text-[16px] leading-relaxed text-white/75">{item.a}</div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

function listWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}
