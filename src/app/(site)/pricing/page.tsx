import type { Metadata } from "next";
import Link from "next/link";
import { MegaHeader } from "@/components/ui/mega-header";
import { PricingPlans } from "@/features/billing/PricingPlans";
import { AI_MONTHLY_CREDITS, PREMIUM_BY_HAND, payableMethods } from "@/features/billing/money";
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
  const payText = methods.length ? listWords(methods.map((m) => m.name)) : null;

  const faq: { q: string; a: React.ReactNode }[] = [
    {
      q: "how do i pay?",
      a: payText ? (
        `send the money with ${payText}, then type the transaction ID on the next page. we check it by hand and switch premium on, usually within a day.`
      ) : (
        <>
          online payment is being set up.{" "}
          <Link href={PREMIUM_BY_HAND} className="text-c6 underline underline-offset-4">
            message us
          </Link>{" "}
          and we will tell you how to pay and switch premium on by hand.
        </>
      ),
    },
    {
      q: "does it renew by itself?",
      a: "nope. nothing is ever charged by itself. when your time is up, pay again if you want more.",
    },
    {
      q: "what happens when premium ends?",
      a: "nothing scary. every paper you made stays saved. PDFs get the papawiz watermark again, and the AI tools switch off until you renew.",
    },
    {
      q: "can i get a refund?",
      a: (
        <>
          yes, the full amount if you ask within 7 days of your first premium payment being switched on. the other cases are on the{" "}
          <Link href="/refunds" className="text-c6 underline underline-offset-4">
            refunds page
          </Link>
          .
        </>
      ),
    },
    {
      q: "is the AI unlimited?",
      a: `no. premium has ${AI_MONTHLY_CREDITS} credits a month: 1 for a worked solution, 1 for a new question, 3 for marking a solved paper. the AI is a free service shared by the whole site, so it also has a daily limit that resets at 6am Bangladesh time. it can be wrong, so always check it.`,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 md:px-6 md:py-16">
      <MegaHeader label="pricing 💸" title="free. or extra." sticker="money" tone="c4" align="center">
        past papers and making papers are free. premium takes the watermark off, adds your school&apos;s name, and turns on the AI tools.
      </MegaHeader>

      <div className="mt-8">
        <PricingPlans
          prices={settings.prices}
          freeHref={user ? "/generate" : "/signup"}
          freeLabel={user ? "make a paper" : "start free"}
          currentPlan={currentPlan}
          payText={payText}
        />
      </div>

      <section aria-labelledby="faq-title" className="mt-16 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 id="faq-title" className="mega text-[clamp(3rem,8vw,5.5rem)] text-white">
            questions
          </h2>
          <p className="mt-5 max-w-sm text-white/65">
            something else?{" "}
            <Link href="/contact" className="text-c6 underline underline-offset-4">
              message us
            </Link>
            .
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
