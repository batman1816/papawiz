import { accountMenuItems, canUse, displayName, initialOf, isPremiumAccount } from "@/features/account/tools";
import { getAccount, isStaff } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { AccountMenuBody } from "./AccountMenuBody";
import { DisclosureMenu } from "./DisclosureMenu";

/** "my account": everything that belongs to the person, in one menu. The same on the home page and everywhere else. */
export async function AccountMenu({ email, className, compact = false }: { email: string | null; className?: string; compact?: boolean }) {
  const account = await getAccount();
  const name = displayName(account, email);
  const premium = isPremiumAccount(account);
  const entitled = canUse(account, "ai.answers") || canUse(account, "ai.generate") || canUse(account, "ai.grading");
  return (
    <DisclosureMenu
      className={className}
      label={`my account (${name})`}
      summaryClassName="flex h-9 items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] py-1 pl-1 pr-3 text-sm font-semibold text-white/90 transition-colors hover:bg-white/10"
      summary={
        <>
          <span className="grid size-7 place-items-center rounded-full bg-c6 text-[13px] font-extrabold text-black" aria-hidden="true">
            {initialOf(name)}
          </span>
          <span className={cn("whitespace-nowrap", compact && "hidden sm:inline")}>my account</span>
          <svg viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180" aria-hidden="true">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </>
      }
      panelClassName="w-64"
    >
      <AccountMenuBody name={name} email={account?.email ?? email} premium={premium} entitled={entitled} items={accountMenuItems({ premium, staff: isStaff(account) })} />
    </DisclosureMenu>
  );
}
