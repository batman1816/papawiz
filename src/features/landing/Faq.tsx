import Link from "next/link";
import type { FaqItem } from "./faq";
import { WRAP } from "./Section";

export function Faq({ items }: { items: FaqItem[] }) {
  return (
    <section id="questions" aria-labelledby="questions-title" className={`${WRAP} grid scroll-mt-20 gap-x-10 gap-y-6 py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]`}>
      <div>
      <h2 id="questions-title" className="mega text-[clamp(2.75rem,5.4vw,5rem)] leading-[0.88] text-white">
        common <br className="max-lg:hidden" />
        questions
      </h2>
        <p className="mt-4 text-[17px] text-white/75">
          Something else?{" "}
          <Link href="/contact" className="inline-flex min-h-11 items-center font-semibold text-white underline decoration-c6 decoration-2 underline-offset-[6px] hover:text-c6">
            message us
          </Link>
        </p>
      </div>
      <div className="self-start border-t border-white/30 bg-black">
        {items.map((item) => (
          <details key={item.q} name="home-faq" className="group border-b border-white/20">
            <summary className="flex min-h-14 list-none items-center justify-between gap-4 py-2.5 text-lg font-semibold hover:text-c1">
              {item.q}
              <svg viewBox="0 0 16 16" className="size-4 shrink-0 transition-transform group-open:rotate-45" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M8 2v12M2 8h12" />
              </svg>
            </summary>
            <p className="max-w-3xl pb-5 pr-8 text-[17px] leading-relaxed text-white/80">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
