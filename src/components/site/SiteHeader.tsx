import Link from "next/link";
import { accountMenuItems, canUse, displayName, initialOf, isPremiumAccount } from "@/features/account/tools";
import { getAccount, getUser, isStaff } from "@/lib/auth";
import { ButtonLink } from "@/components/ui/button";
import { AccountMenuBody } from "./AccountMenuBody";
import { DisclosureMenu } from "./DisclosureMenu";
import { Wordmark } from "./Wordmark";

const nav = [
  { href: "/generate", label: "build a paper", color: "var(--color-c2)" },
  { href: "/papers", label: "my papers", color: "var(--color-c1)" },
  { href: "/account#ai", label: "AI tools", color: "var(--color-c6)" },
  { href: "/pricing", label: "pricing", color: "var(--color-c4)" },
];

const mobileItem = "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm hover:bg-white/5";

export async function SiteHeader() {
  const user = await getUser();
  // One my_account read, cached for the whole request (pages call getAccount too).
  const account = user ? await getAccount() : null;
  const name = user ? displayName(account, user.email) : "";
  const premium = isPremiumAccount(account);
  const staff = isStaff(account);
  const entitled = canUse(account, "ai.answers") || canUse(account, "ai.generate") || canUse(account, "ai.grading");
  const items = accountMenuItems({ premium, staff });
  const body = user ? <AccountMenuBody name={name} email={account?.email ?? user.email} premium={premium} entitled={entitled} items={items} /> : null;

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
              <DisclosureMenu
                label={`account menu for ${name}`}
                summaryClassName="flex h-9 items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] py-1 pl-1 pr-3.5 text-sm font-semibold text-white/90 transition-colors hover:bg-white/10"
                summary={
                  <>
                    <span className="grid size-7 place-items-center rounded-full bg-c6 text-[13px] font-extrabold text-black" aria-hidden="true">
                      {initialOf(name)}
                    </span>
                    <span className="max-w-[110px] truncate">{name}</span>
                    <svg viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180" aria-hidden="true">
                      <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  </>
                }
                panelClassName="w-64"
              >
                {body}
              </DisclosureMenu>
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
        <DisclosureMenu
          className="ml-auto md:hidden"
          label="Menu"
          summaryClassName="label flex h-9 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 text-white/85"
          summary={
            <>
              {user ? (
                <span className="grid size-5 place-items-center rounded-full bg-c6 text-[11px] font-extrabold text-black" aria-hidden="true">
                  {initialOf(name)}
                </span>
              ) : null}
              menu
              <svg viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180" aria-hidden="true">
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </>
          }
          panelClassName="w-[min(18rem,calc(100vw-2rem))]"
        >
          {user ? (
            <div className="px-1 pb-2 pt-1">
              <ButtonLink href="/generate" size="md" className="w-full">
                new paper ✨
              </ButtonLink>
            </div>
          ) : null}
          <nav aria-label="Main (mobile)">
            {nav.map((item) => (
              <Link key={item.href} href={item.href} className={mobileItem}>
                <span className="size-1.5 rounded-full" style={{ background: item.color }} aria-hidden="true" />
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="my-2 h-px bg-white/10" />
          {user ? (
            body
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
        </DisclosureMenu>
      </div>
    </header>
  );
}
