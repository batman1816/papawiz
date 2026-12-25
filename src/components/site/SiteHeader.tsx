import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { getUser } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { AccountMenu } from "./AccountMenu";
import { DisclosureMenu } from "./DisclosureMenu";
import { NavLinks } from "./NavLinks";
import { Wordmark } from "./Wordmark";

/** The one header, on every page including the home page. `slim` leaves more room for a paper. */
export async function SiteHeader({ slim = false }: { slim?: boolean }) {
  const user = await getUser();
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-black/85 backdrop-blur-md">
      <a
        href="#main"
        className="label sr-only z-[60] rounded bg-white px-3 py-2 text-black focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        skip to content
      </a>
      <div className={cn("mx-auto flex items-center gap-2 px-4", slim ? "h-14" : "h-16 max-w-[1600px] md:h-[72px] md:px-6")}>
        <Wordmark className="mr-auto md:mr-4" />
        <nav aria-label="Main" className="mr-auto hidden items-center md:flex">
          <NavLinks variant="bar" />
        </nav>

        {user ? (
          <AccountMenu email={user.email} compact />
        ) : (
          <>
            <ButtonLink href="/login" variant="ghost" className="max-md:hidden">
              sign in
            </ButtonLink>
            <ButtonLink href="/signup" variant="white" className="max-md:px-4">
              start free
            </ButtonLink>
          </>
        )}

        <DisclosureMenu
          className="md:hidden"
          label="Menu"
          summaryClassName="flex h-11 items-center gap-2 rounded-full border border-white/20 bg-white/[0.06] px-4 text-sm font-semibold text-white"
          summary={
            <>
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M2 5h12M2 11h12" className="group-open:hidden" />
                <path d="m3.5 3.5 9 9m0-9-9 9" className="hidden group-open:block" />
              </svg>
              menu
            </>
          }
          panelClassName="w-[min(20rem,calc(100vw-2rem))]"
        >
          <nav aria-label="Main">
            <NavLinks variant="list" />
          </nav>
          {user ? null : (
            <>
              <div className="my-2 h-px bg-white/10" />
              <Link href="/login" className="flex min-h-12 items-center rounded-xl px-4 text-[17px] font-semibold text-white/70 hover:bg-white/5 hover:text-white">
                sign in
              </Link>
            </>
          )}
        </DisclosureMenu>
      </div>
    </header>
  );
}
