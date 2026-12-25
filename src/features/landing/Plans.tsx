import Link from "next/link";
import { AI_MONTHLY_CREDITS, taka } from "@/features/billing/money";
import type { Prices } from "@/lib/public-data";
import { cn } from "@/lib/cn";
import { Section } from "./Section";

const FREE = ["every past paper and subject we have", "as many papers of your own as you like, no daily limit", "print-ready PDFs with mark schemes", "1 catch: a small papawiz watermark on each PDF. that's it"];
const PREMIUM = [
  "everything in free, without the watermark",
  "AI checks your answers from photos",
  "AI worked solutions and similar questions",
  "your school's name, logo and cover page",
];

function Plan({ tone, name, price, per, note, items, href, cta }: { tone: string; name: string; price: string; per: string; note: string; items: string[]; href: string; cta: string }) {
  return (
    <article className={cn("flex flex-col rounded-3xl p-5 text-black sm:p-7", tone)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="mega text-[2.1rem] leading-none sm:text-[2.6rem]">{name}</h3>
        <p className="font-bold">
          <span className="font-display text-[2.1rem] font-extrabold leading-none tracking-[-0.05em] sm:text-[2.6rem]">{price}</span> {per}
        </p>
      </div>
      <ul className="mt-4 border-t-[1.5px] border-black">
        {items.map((f) => (
          <li key={f} className="border-b border-black/20 py-2.5 text-[17px] leading-snug">
            {f}
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-4 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-xs text-[15px] leading-snug text-black/75">{note}</p>
        <Link href={href} className="inline-flex h-12 shrink-0 items-center justify-center rounded-full bg-black px-6 font-bold text-white transition-transform hover:-translate-y-0.5">
          {cta}
        </Link>
      </div>
    </article>
  );
}

export function Plans({ prices, signedIn }: { prices: Prices; signedIn: boolean }) {
  return (
    <Section id="plans" title="free. like, actually." intro="Past papers and making papers stay free. We make money from extras, not from locking questions.">
      <div className="grid gap-4 md:grid-cols-2">
        <Plan
          tone="bg-white"
          name="free"
          price={taka(0)}
          per="forever"
          items={FREE}
          note="No card, no cap."
          href={signedIn ? "/generate" : "/signup"}
          cta={signedIn ? "make a paper" : "start free"}
        />
        <Plan
          tone="bg-c4"
          name="premium"
          price={taka(prices.premium.monthly)}
          per="a month"
          items={PREMIUM}
          note={`Or ${taka(prices.premium.yearly)} a year. Includes ${AI_MONTHLY_CREDITS} AI credits a month, with a shared daily limit.`}
          href="/pricing"
          cta="see premium"
        />
      </div>
    </Section>
  );
}
