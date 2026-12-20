import Link from "next/link";
import { getUser } from "@/lib/auth";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "@/components/ui/misc";
import { Wordmark } from "./Wordmark";

const nav = [
  { href: "/generate", label: "Build a paper" },
  { href: "/#subjects", label: "Subjects" },
  { href: "/pricing", label: "Pricing" },
];

export async function SiteHeader() {
  const user = await getUser();
  return (
    <header className="relative z-20 border-b border-line bg-paper">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>
      <Container className="flex h-16 items-center gap-8">
        <Wordmark />
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-2 text-sm text-ink-2 transition-colors hover:bg-paper-2 hover:text-ink"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          {user ? (
            <>
              <ButtonLink href="/papers" variant="ghost" size="sm">
                My papers
              </ButtonLink>
              <ButtonLink href="/account" variant="secondary" size="sm">
                Account
              </ButtonLink>
            </>
          ) : (
            <>
              <ButtonLink href="/login" variant="ghost" size="sm">
                Sign in
              </ButtonLink>
              <ButtonLink href="/signup" size="sm">
                Create free account
              </ButtonLink>
            </>
          )}
        </div>
        <details className="group relative ml-auto md:hidden">
          <summary
            className="flex h-9 items-center gap-2 rounded-md border border-line-strong bg-white px-3 text-[13px] font-medium"
            aria-label="Menu"
          >
            Menu
            <svg viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180" aria-hidden="true">
              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </summary>
          <div className="absolute right-0 top-11 w-56 rounded-lg border border-line bg-white p-2 shadow-paper">
            {nav.map((item) => (
              <Link key={item.href} href={item.href} className="block rounded-md px-3 py-2 text-sm hover:bg-paper-2">
                {item.label}
              </Link>
            ))}
            <div className="my-2 h-px bg-line" />
            {user ? (
              <>
                <Link href="/papers" className="block rounded-md px-3 py-2 text-sm hover:bg-paper-2">
                  My papers
                </Link>
                <Link href="/account" className="block rounded-md px-3 py-2 text-sm hover:bg-paper-2">
                  Account
                </Link>
              </>
            ) : (
              <>
                <Link href="/login" className="block rounded-md px-3 py-2 text-sm hover:bg-paper-2">
                  Sign in
                </Link>
                <Link href="/signup" className="block rounded-md px-3 py-2 text-sm font-medium text-accent hover:bg-paper-2">
                  Create free account
                </Link>
              </>
            )}
          </div>
        </details>
      </Container>
    </header>
  );
}
