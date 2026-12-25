import Link from "next/link";
import { Suspense } from "react";
import { getAiCredits } from "@/features/account/credits";
import { creditsShort, type MenuItem } from "@/features/account/tools";

const itemClass = "flex min-h-11 items-center rounded-xl px-3 text-[15px] text-white/85 hover:bg-white/5 hover:text-white";

async function CreditsLine({ entitled }: { entitled: boolean }) {
  const credits = entitled ? await getAiCredits() : null;
  return <p className="label text-white/55">{creditsShort(credits, entitled)}</p>;
}

/** The inside of the account menu: who, plan + credits, links, sign out. A server component. */
export function AccountMenuBody({
  name,
  email,
  premium,
  entitled,
  items,
}: {
  name: string;
  email: string | null;
  premium: boolean;
  entitled: boolean;
  items: MenuItem[];
}) {
  return (
    <>
      <div className="px-3 pb-2 pt-1.5">
        <p className="truncate text-sm font-semibold text-white">{name}</p>
        {email ? <p className="truncate text-xs text-white/60">{email}</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={premium ? "label rounded-full bg-c4 px-2 py-0.5 text-black" : "label rounded-full border border-white/20 px-2 py-0.5 text-white/70"}>
            {premium ? "premium ✨" : "free"}
          </span>
          <Suspense fallback={<p className="label text-white/55">AI credits…</p>}>
            <CreditsLine entitled={entitled} />
          </Suspense>
        </div>
      </div>
      <div className="my-1 h-px bg-white/10" />
      <nav aria-label="Account">
        {items.map((it) => (
          <Link key={it.href} href={it.href} className={it.href === "/upgrade" ? `${itemClass} font-semibold text-c4` : itemClass}>
            {it.label}
          </Link>
        ))}
      </nav>
      <div className="my-1 h-px bg-white/10" />
      <form method="post" action="/auth/signout">
        <button type="submit" className={`${itemClass} w-full text-left`}>
          sign out
        </button>
      </form>
    </>
  );
}
