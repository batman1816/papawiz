import Link from "next/link";
import { getUser } from "@/lib/auth";
import { ButtonLink } from "@/components/ui/button";
import { Wordmark } from "./Wordmark";

const nav = [
  { href: "/generate", label: "build a paper", color: "var(--color-c2)" },
  { href: "/papers", label: "my papers", color: "var(--color-c1)" },
  { href: "/pricing", label: "pricing", color: "var(--color-c4)" },
];

export async function SiteHeader() {
  const user = await getUser();
  return (
    <header className="sticky top-0 z-40 border-b border-white/5 bg-black/70 backdrop-blur-md">
      <a
        href="#main"
        className="label sr-only z-[60] rounded bg-white px-3 py-2 text-black focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        skip to content
      </a>
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-6 px-4 md:h-[72px] md:px-6">
        <Wordmark />
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium text-white/70 transition-colors hover:bg-white/5 hover:text-white"
            >
              <span className="size-1.5 rounded-full" style={{ background: item.color }} aria-hidden="true" />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          {user ? (
            <>
              <ButtonLink href="/account" variant="secondary" size="sm">
                account
              </ButtonLink>
              <ButtonLink href="/generate" size="sm">
                new paper ✨
              </ButtonLink>
            </>
          ) : (
            <>
              <ButtonLink href="/login" variant="ghost" size="sm">
                sign in
              </ButtonLink>
              <ButtonLink href="/signup" size="sm">
                start free
              </ButtonLink>
            </>
          )}
        </div>
        <details className="group relative ml-auto md:hidden">
          <summary
            className="label flex h-9 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 text-white/85"
            aria-label="Menu"
          >
            menu
            <svg viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180" aria-hidden="true">
              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </summary>
          <div className="absolute right-0 top-12 w-60 rounded-2xl border border-white/10 bg-surface-2 p-2 shadow-paper">
            {nav.map((item) => (
              <Link key={item.href} href={item.href} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm hover:bg-white/5">
                <span className="size-1.5 rounded-full" style={{ background: item.color }} aria-hidden="true" />
                {item.label}
              </Link>
            ))}
            <div className="my-2 h-px bg-white/10" />
            {user ? (
              <Link href="/account" className="block rounded-xl px-3 py-2.5 text-sm hover:bg-white/5">
                account
              </Link>
            ) : (
              <>
                <Link href="/login" className="block rounded-xl px-3 py-2.5 text-sm hover:bg-white/5">
                  sign in
                </Link>
                <Link href="/signup" className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-accent hover:bg-white/5">
                  start free →
                </Link>
              </>
            )}
          </div>
        </details>
      </div>
    </header>
  );
}
