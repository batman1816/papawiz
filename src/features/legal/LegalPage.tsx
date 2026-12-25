import Link from "next/link";
import type { ReactNode } from "react";

const PAGES = [
  { href: "/terms", label: "terms" },
  { href: "/privacy", label: "privacy" },
  { href: "/refunds", label: "refunds" },
  { href: "/copyright", label: "copyright" },
];

export const LEGAL_UPDATED = "22 December 2026";

export function LegalPage({
  title,
  kicker,
  sticker,
  current,
  children,
}: {
  title: string;
  kicker: string;
  sticker: string;
  current: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-14 md:px-6 md:pt-20">
      <div className="relative max-w-3xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/stickers/${sticker}.png`}
          alt=""
          aria-hidden="true"
          width={96}
          height={96}
          className="sticker absolute -top-4 right-0 h-20 w-20 rotate-12 md:-right-24 md:h-24 md:w-24"
        />
        <p className="label pr-20 text-c6 md:pr-0">the boring stuff · updated {LEGAL_UPDATED}</p>
        <h1 className="mega mt-5 text-[64px] leading-[0.85] md:text-[96px]">{title}</h1>
        <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/75">{kicker}</p>
      </div>
      <div className="mt-12 grid gap-12 lg:grid-cols-[1fr_220px]">
        <article className="prose-doc max-w-3xl">{children}</article>
        <nav aria-label="Legal pages" className="order-first lg:order-none">
          <ul className="flex flex-wrap gap-2 lg:sticky lg:top-28 lg:flex-col">
            {PAGES.map((p) => (
              <li key={p.href}>
                <Link
                  href={p.href}
                  aria-current={p.href === current ? "page" : undefined}
                  className={`label inline-flex rounded-full border min-h-10 items-center px-4 transition-colors ${
                    p.href === current
                      ? "border-c6 bg-c6 text-black"
                      : "border-white/15 text-white/70 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
