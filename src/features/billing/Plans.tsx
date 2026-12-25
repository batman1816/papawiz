import Link from "next/link";
import type { Prices } from "@/lib/public-data";
import { AI_MONTHLY_CREDITS, PERIOD_WORDS, priceFor, taka, yearlyPerMonth, yearlySavingPercent, type BillingPeriod } from "./money";

export const FREE_FEATURES = [
  "real past-paper questions for every subject we have",
  "as many papers as you like, no daily limit",
  "choose the topics, length and difficulty",
  "swap or remove any question",
  "PDFs with answer space, plus a teacher copy",
];

export const PREMIUM_FEATURES: { text: string }[] = [
  { text: "everything in free" },
  { text: "no papawiz watermark on your PDFs" },
  { text: "your school or coaching centre's name and logo on every paper" },
  { text: "new questions written by AI, with answers and mark schemes" },
  { text: "AI worked solutions on the teacher copy" },
  { text: "AI marks your solved paper from photos" },
  { text: `${AI_MONTHLY_CREDITS} AI credits a month` },
];

const darkButton =
  "inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-black px-7 text-base font-bold text-white transition-transform hover:-translate-y-0.5 focus-visible:outline-black";

/** Free and Premium side by side: white card and violet card, like the home page. */
export function PlanCards({
  prices,
  period = "monthly",
  freeHref = "/signup",
  freeLabel = "start free",
  payText = "bKash, Nagad or bank",
  currentPlan,
  headingLevel = "h2",
}: {
  prices: Prices;
  period?: BillingPeriod;
  freeHref?: string;
  freeLabel?: string;
  /** How people can pay right now, or null while payments are being set up. */
  payText?: string | null;
  currentPlan?: "free" | "premium" | null;
  headingLevel?: "h2" | "h3";
}) {
  const H = headingLevel;
  const price = priceFor(prices, period);
  const saving = yearlySavingPercent(prices);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <article className="flex flex-col rounded-3xl bg-white p-7 text-black sm:p-9">
        <div className="flex items-center justify-between gap-3">
          <H className="font-display text-4xl font-extrabold tracking-[-0.05em]">free</H>
          {currentPlan === "free" ? <span className="label rounded-full bg-black px-3 py-1 text-white">your plan</span> : null}
        </div>
        <p className="mt-6 flex items-baseline gap-2">
          <span className="font-display text-[64px] font-extrabold leading-none tracking-[-0.06em] sm:text-[80px]">{taka(0)}</span>
          <span className="text-base font-semibold text-black/60">forever</span>
        </p>
        <p className="mt-2 text-[15px] text-black/65">no card, no cap. 1 catch: a small papawiz watermark on your PDFs. that&apos;s it.</p>
        <ul className="mt-7 space-y-3">
          {FREE_FEATURES.map((f) => (
            <li key={f} className="flex gap-3 text-[17px] leading-snug">
              <span aria-hidden="true">✅</span>
              {f}
            </li>
          ))}
        </ul>
        <div className="mt-auto pt-8">
          <Link href={freeHref} className={darkButton}>
            {freeLabel}
          </Link>
        </div>
      </article>

      <article className="relative flex flex-col overflow-hidden rounded-3xl bg-c4 p-7 text-black sm:p-9">
        <div className="flex items-center justify-between gap-3">
          <H className="font-display text-4xl font-extrabold tracking-[-0.05em]">premium</H>
          {currentPlan === "premium" ? <span className="label rounded-full bg-black px-3 py-1 text-white">your plan ✨</span> : null}
        </div>
        <p className="mt-6 flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-[64px] font-extrabold leading-none tracking-[-0.06em] sm:text-[80px]">{taka(price)}</span>
          <span className="text-base font-semibold text-black/80">{PERIOD_WORDS[period].per}</span>
        </p>
        <p className="mt-2 text-[15px] text-black/80" aria-live="polite">
          {period === "yearly"
            ? `that's about ${taka(yearlyPerMonth(prices))}/month, paid once a year${saving > 0 ? `. you save ${saving}%` : ""}.`
            : payText
              ? `pay with ${payText}. it never renews by itself.`
              : "it never renews by itself."}
        </p>
        <ul className="mt-7 space-y-3">
          {PREMIUM_FEATURES.map((f) => (
            <li key={f.text} className="flex gap-3 text-[17px] leading-snug">
              <span aria-hidden="true">✨</span>
              {f.text}
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-black/80">the AI can be wrong, and there is a daily limit for the whole site. see the questions below.</p>
        <div className="relative z-10 mt-auto pb-6 pt-8 sm:pb-0 sm:pr-16">
          <Link href={`/upgrade?period=${period}`} className={darkButton}>
            {currentPlan === "premium" ? "add more time" : "get premium"}
          </Link>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/stickers/gem.png"
          alt=""
          aria-hidden="true"
          width={110}
          height={110}
          className="sticker pointer-events-none absolute -bottom-5 -right-5 w-[88px] rotate-12 sm:w-[110px]"
        />
      </article>
    </div>
  );
}
