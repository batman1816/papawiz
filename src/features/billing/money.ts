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

/** Plain-words names for entitlement keys. `soon` = the key exists but the feature isn't built yet. */
export const ENTITLEMENT_WORDS: Record<string, { text: string; soon?: boolean }> = {
  "pdf.no_platform_watermark": { text: "no papawiz watermark on your PDFs" },
  "pdf.custom_branding": { text: "your school or coaching centre's name on papers" },
  "pdf.custom_watermark": { text: "your own watermark", soon: true },
  "templates.save": { text: "saved paper templates", soon: true },
  "ai.generate": { text: "AI wizard: fresh similar questions", soon: true },
  "ai.answers": { text: "AI answers", soon: true },
  "ai.mark_schemes": { text: "AI mark schemes", soon: true },
  "ai.monthly_credits": { text: "monthly AI credits", soon: true },
};
