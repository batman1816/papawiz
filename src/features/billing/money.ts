import type { PaymentMethod, Prices } from "@/lib/public-data";

export type BillingPeriod = "monthly" | "yearly";

/** ৳2,499 (Indian/Bangladeshi digit grouping). Safe in client code, unlike lib/public-data. */
export function taka(amount: number): string {
  return `৳${amount.toLocaleString("en-IN")}`;
}

export function priceFor(prices: Prices, period: BillingPeriod): number {
  return period === "yearly" ? prices.premium.yearly : prices.premium.monthly;
}

/** What a year works out to per month, rounded to the taka. */
export function yearlyPerMonth(prices: Prices): number {
  return Math.round(prices.premium.yearly / 12);
}

/** Percentage saved by paying yearly instead of 12 months (0 when it isn't cheaper). */
export function yearlySavingPercent(prices: Prices): number {
  const twelve = prices.premium.monthly * 12;
  if (twelve <= 0 || prices.premium.yearly >= twelve) return 0;
  return Math.round((1 - prices.premium.yearly / twelve) * 100);
}

/** Only methods with an account number people can actually pay to. */
export function payableMethods(methods: PaymentMethod[] | null | undefined): PaymentMethod[] {
  return (methods ?? []).filter((m) => typeof m.account === "string" && m.account.trim() !== "");
}

export const PERIOD_WORDS: Record<BillingPeriod, { label: string; per: string; time: string }> = {
  monthly: { label: "monthly", per: "/month", time: "1 month" },
  yearly: { label: "yearly", per: "/year", time: "1 year" },
};

/** Credits a premium account gets each month (the plan row in the database says the same). */
export const AI_MONTHLY_CREDITS = 200;

/** One honest line about the AI: shared free service, monthly credits, daily limit. Used on every page that sells it. */
export const AI_FAIR_USE =
  "the AI can be wrong, so check it. it is a free service shared by the whole site: if today's limit is used up, it comes back at 6am Bangladesh time.";

/** While there is no payment account to send money to, people ask for premium with a message that is already written. */
export const PREMIUM_BY_HAND = "/contact?topic=billing&about=premium";

/** Plain-words names for entitlement keys. */
export const ENTITLEMENT_WORDS: Record<string, { text: string }> = {
  "pdf.no_platform_watermark": { text: "no papawiz watermark on your PDFs" },
  "pdf.custom_branding": { text: "your school or coaching centre's name on papers" },
  "pdf.custom_watermark": { text: "your own watermark" },
  "templates.save": { text: "saved logo, cover page and paper templates" },
  "ai.generate": { text: "AI questions: fresh ones that test the same skill" },
  "ai.answers": { text: "AI worked solutions for your papers" },
  "ai.mark_schemes": { text: "AI mark schemes" },
  "ai.grading": { text: "AI checks your solved paper from photos" },
  "ai.monthly_credits": { text: `${AI_MONTHLY_CREDITS} AI credits every month` },
};
