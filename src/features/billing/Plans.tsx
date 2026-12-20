import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { formatTaka, type Prices } from "@/lib/public-data";
import { cn } from "@/lib/cn";

export const FREE_FEATURES = [
  "Unlimited exam papers, no daily limits",
  "Every syllabus, topic and year we hold",
  "Choose marks, time, question types and difficulty",
  "Swap, reorder and lock questions",
  "A4 PDF with answer space, plus a teacher copy",
  "Saved paper history",
];

export const PREMIUM_FEATURES: { text: string; soon?: boolean }[] = [
  { text: "Everything in Free" },
  { text: "No PapaWiz watermark on your PDFs" },
  { text: "Your school or coaching centre's name on every paper" },
  { text: "Custom cover page, headers and logo", soon: true },
  { text: "AI-written similar questions with answers", soon: true },
];

function Check({ muted }: { muted?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("mt-[3px] size-4 shrink-0", muted ? "text-faint" : "text-accent")} aria-hidden="true">
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function PlanCards({
  prices,
  period = "monthly",
  freeHref = "/signup",
  premiumHref = "/upgrade",
  currentPlan,
}: {
  prices: Prices;
  period?: "monthly" | "yearly";
  freeHref?: string;
  premiumHref?: string;
  currentPlan?: "free" | "premium" | null;
}) {
  const price = period === "yearly" ? prices.premium.yearly : prices.premium.monthly;
  const perMonth = Math.round(prices.premium.yearly / 12);
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <div className="flex flex-col rounded-lg border border-line bg-surface p-7 sm:p-8">
        <div className="flex items-center justify-between">
          <h3 className="text-[24px]">Free</h3>
          {currentPlan === "free" ? <Badge>Your plan</Badge> : null}
        </div>
        <p className="mt-1.5 text-sm text-muted">For every student and teacher.</p>
        <p className="mt-7 flex items-baseline gap-1.5">
          <span className="font-display text-[44px] leading-none">{formatTaka(0)}</span>
          <span className="text-sm text-muted">forever</span>
        </p>
        <ul className="mt-7 space-y-3 text-[14.5px] text-ink-2">
          {FREE_FEATURES.map((f) => (
            <li key={f} className="flex gap-3">
              <Check />
              {f}
            </li>
          ))}
        </ul>
        <p className="mt-6 text-[13px] text-muted">Free PDFs carry a small PapaWiz watermark.</p>
        <div className="mt-auto pt-8">
          <ButtonLink href={freeHref} variant="secondary" className="w-full">
            {currentPlan ? "Build a paper" : "Create free account"}
          </ButtonLink>
        </div>
      </div>

      <div className="flex flex-col rounded-lg border border-accent bg-surface p-7 ring-1 ring-accent sm:p-8">
        <div className="flex items-center justify-between">
          <h3 className="text-[24px]">Premium</h3>
          {currentPlan === "premium" ? <Badge tone="accent">Your plan</Badge> : <Badge tone="accent">For schools</Badge>}
        </div>
        <p className="mt-1.5 text-sm text-muted">For teachers, tutors and coaching centres.</p>
        <p className="mt-7 flex items-baseline gap-1.5">
          <span className="font-display text-[44px] leading-none">{formatTaka(price)}</span>
          <span className="text-sm text-muted">{period === "yearly" ? "a year" : "a month"}</span>
        </p>
        <p className="mt-2 text-[13px] text-muted">
          {period === "yearly"
            ? `About ${formatTaka(perMonth)} a month, billed once a year.`
            : `Or ${formatTaka(prices.premium.yearly)} a year. Pay with bKash, Nagad or bank transfer.`}
        </p>
        <ul className="mt-7 space-y-3 text-[14.5px] text-ink-2">
          {PREMIUM_FEATURES.map((f) => (
            <li key={f.text} className="flex gap-3">
              <Check muted={f.soon} />
              <span className={f.soon ? "text-muted" : undefined}>
                {f.text}
                {f.soon ? <Badge className="ml-2 align-[1px]">Soon</Badge> : null}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-auto pt-8">
          <ButtonLink href={premiumHref} className="w-full">
            {currentPlan === "premium" ? "Manage Premium" : "Get Premium"}
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
