import Link from "next/link";
import type { Prices } from "@/lib/public-data";
import { cn } from "@/lib/cn";
import { PERIOD_WORDS, priceFor, taka, yearlyPerMonth, yearlySavingPercent, type BillingPeriod } from "./money";

export const FREE_FEATURES = [
  "unlimited papers. no daily limit, no cap",
  "every syllabus, topic + year we hold",
  "pick marks, time, question types + difficulty",
  "swap, reorder + lock questions",
  "A4 PDF with answer space, plus a teacher copy",
  "your saved paper history",
];

export const PREMIUM_FEATURES: { text: string; soon?: boolean }[] = [
  { text: "everything in free" },
  { text: "no papawiz watermark on your PDFs" },
  { text: "your school or coaching centre's name on every paper" },
  { text: "logo, cover page + saved templates", soon: true },
  { text: "AI wizard: fresh similar questions", soon: true },
  { text: "AI answers + mark schemes", soon: true },
];

const darkButton =
  "inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-black px-7 text-base font-bold text-white transition-transform hover:-translate-y-0.5 focus-visible:outline-black";

/** Free and Premium side by side: white card and violet card, like the home page. */
export function PlanCards({
  prices,
  period = "monthly",
  freeHref = "/signup",
  freeLabel = "start free ↗",
  premiumHref = "/upgrade",
  currentPlan,
  headingLevel = "h2",
}: {
  prices: Prices;
  period?: BillingPeriod;
  freeHref?: string;
  freeLabel?: string;
  premiumHref?: string;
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
          <span className="label rounded-full bg-black px-3 py-1 text-white">
            {currentPlan === "free" ? "your plan" : "forever"}
          </span>
        </div>
        <p className="mt-6 flex items-baseline gap-2">
          <span className="font-display text-[64px] font-extrabold leading-none tracking-[-0.06em] sm:text-[80px]">{taka(0)}</span>
          <span className="text-base font-semibold text-black/60">forever</span>
        </p>
        <p className="mt-2 text-[15px] text-black/65">no card. no trial. no catch, except one 👇</p>
        <ul className="mt-7 space-y-3">
          {FREE_FEATURES.map((f) => (
            <li key={f} className="flex gap-3 text-[17px] leading-snug">
              <span aria-hidden="true">✅</span>
              {f}
            </li>
          ))}
        </ul>
        <p className="mt-6 rounded-2xl bg-black/[0.06] px-4 py-3 text-sm text-black/75">
          the catch: free PDFs carry a small papawiz watermark. that&apos;s it.
        </p>
        <div className="mt-auto pt-8">
          <Link href={freeHref} className={darkButton}>
            {freeLabel}
          </Link>
        </div>
      </article>

      <article className="relative flex flex-col overflow-hidden rounded-3xl bg-c4 p-7 text-black sm:p-9">
        <div className="flex items-center justify-between gap-3">
          <H className="font-display text-4xl font-extrabold tracking-[-0.05em]">premium</H>
          <span className="label rounded-full bg-black px-3 py-1 text-white">
            {currentPlan === "premium" ? "your plan ✨" : "for teachers + schools"}
          </span>
        </div>
        <p className="mt-6 flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-[64px] font-extrabold leading-none tracking-[-0.06em] sm:text-[80px]">{taka(price)}</span>
          <span className="text-base font-semibold text-black/65">{PERIOD_WORDS[period].per}</span>
        </p>
        <p className="mt-2 text-[15px] text-black/70" aria-live="polite">
          {period === "yearly"
            ? `that's about ${taka(yearlyPerMonth(prices))}/month, paid once a year${saving > 0 ? `. you save ${saving}%` : ""}.`
            : `or ${taka(prices.premium.yearly)}/year. pay with bKash, Nagad or bank.`}
        </p>
        <ul className="mt-7 space-y-3">
          {PREMIUM_FEATURES.map((f) => (
            <li key={f.text} className={cn("flex gap-3 text-[17px] leading-snug", f.soon && "text-black/60")}>
              <span aria-hidden="true">{f.soon ? "⏳" : "✨"}</span>
              <span>
                {f.text}
                {f.soon ? (
                  <span className="label ml-2 inline-flex rounded-full border border-black/30 px-2 py-0.5 align-[2px] text-[10px]">
                    soon
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        <div className="relative z-10 mt-auto pb-6 pt-8 sm:pb-0 sm:pr-16">
          <Link href={premiumHref} className={darkButton}>
            {currentPlan === "premium" ? "add more time ↗" : "get premium ↗"}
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
