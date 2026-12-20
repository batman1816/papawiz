import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { MegaHeader } from "@/components/ui/mega-header";
import { Notice } from "@/components/ui/misc";
import { ProfileForm } from "@/features/account/ProfileForm";
import { countryOptions } from "@/features/account/countries";
import { ResetPasswordForm } from "@/features/auth/forms";
import { PendingRequestCard } from "@/features/billing/PendingRequestCard";
import { ENTITLEMENT_WORDS } from "@/features/billing/money";
import { getAccount, isStaff, requireUser } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { daysUntil, formatDate } from "@/lib/format-date";
import { getPublicSettings } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser("/account");
  const [account, settings] = await Promise.all([getAccount(), getPublicSettings()]);

  const email = account?.email ?? user.email;
  const name = account?.profile?.display_name?.trim();
  const sub = account?.subscription ?? null;
  const isPremium = sub?.plan === "premium";
  const perks = (account?.entitlements ?? []).map((k) => ({ key: k, ...(ENTITLEMENT_WORDS[k] ?? { text: k }) }));
  perks.sort((a, b) => Number(Boolean(a.soon)) - Number(Boolean(b.soon)));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6 md:py-20">
      <MegaHeader label="your account" title={name ? `hey ${firstWord(name)}` : "account"} sticker="wave" tone="c2" size="md">
        signed in as <span className="break-all text-white">{email ?? "you"}</span>.
      </MegaHeader>

      <div className="mt-8 space-y-3">
        {first(sp.updated) === "password" ? (
          <Notice tone="success" role="status">
            password changed ✅ use the new one next time you sign in.
          </Notice>
        ) : null}
        {first(sp.canceled) ? (
          <Notice tone="neutral" role="status">
            premium request canceled.
          </Notice>
        ) : null}
        {!account ? (
          <Notice tone="danger" role="alert">
            we couldn&apos;t load your account details just now. refresh in a minute.
          </Notice>
        ) : null}
      </div>

      <div className="mt-8 grid items-start gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="min-w-0 space-y-5">
          <Panel title="profile" label="about you" tone="text-c2">
            <ProfileForm email={email} profile={account?.profile ?? null} countries={countryOptions()} />
          </Panel>

          <Panel title="password" label="security" tone="text-c5">
            <p className="mb-5 text-sm text-white/60">
              pick a new one (8+ characters). signed in with google? this adds a password too.
            </p>
            <ResetPasswordForm />
          </Panel>

          <Panel title="leaving?" label="sign out + delete" tone="text-c3">
            <form method="post" action="/auth/signout">
              <button
                type="submit"
                className="inline-flex h-11 items-center rounded-full border border-white/20 bg-white/[0.04] px-5 text-sm font-semibold transition-colors hover:bg-white/10"
              >
                sign out
              </button>
            </form>
            <p className="mt-5 text-sm leading-relaxed text-white/60">
              want your account deleted? there&apos;s no delete button yet.{" "}
              <Link href="/contact?topic=other" className="text-c6 underline underline-offset-4">
                message us
              </Link>{" "}
              from the email on this account and we&apos;ll delete it and your saved papers for good.
            </p>
          </Panel>
        </div>

        <aside className="order-first min-w-0 space-y-5 lg:order-none">
          <section
            aria-labelledby="plan-title"
            className={cn("relative overflow-hidden rounded-3xl p-6 sm:p-7", isPremium ? "bg-c4 text-black" : "border border-white/10 bg-[#0d0d0d]")}
          >
            <p className={cn("label", isPremium ? "text-black/70" : "text-white/45")}>your plan</p>
            <h2 id="plan-title" className="mt-2 font-display text-5xl font-extrabold lowercase tracking-[-0.05em]">
              {isPremium ? "premium ✨" : "free"}
            </h2>
            {isPremium ? (
              <p className="mt-2 font-semibold">
                {sub?.period_end
                  ? `until ${formatDate(sub.period_end)} · ${daysUntil(sub.period_end)} days left`
                  : "lifetime: it never ends 🎉"}
              </p>
            ) : (
              <p className="mt-2 text-white/70">unlimited papers. PDFs carry a small papawiz watermark.</p>
            )}

            {perks.length > 0 ? (
              <ul className="mt-5 space-y-2">
                {perks.map((p) => (
                  <li key={p.key} className={cn("flex gap-2.5 text-[15px]", p.soon && (isPremium ? "text-black/55" : "text-white/50"))}>
                    <span aria-hidden="true">{p.soon ? "⏳" : "✅"}</span>
                    <span>
                      {p.text}
                      {p.soon ? " (soon)" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-6">
              {isPremium ? (
                <Link
                  href="/upgrade"
                  className="inline-flex h-11 items-center rounded-full bg-black px-5 text-sm font-bold text-white transition-transform hover:-translate-y-0.5"
                >
                  add more time →
                </Link>
              ) : (
                <ButtonLink href="/upgrade">get premium →</ButtonLink>
              )}
            </div>
          </section>

          {account?.pending_request ? (
            <PendingRequestCard request={account.pending_request} methods={settings.payment.methods} back="/account" compact />
          ) : null}

          <section aria-labelledby="papers-title" className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 sm:p-7">
            <p className="label text-c1">your papers</p>
            <p className="mt-2 flex items-baseline gap-3">
              <span className="font-display text-7xl font-extrabold leading-none tracking-[-0.06em] text-c1">{account?.papers ?? 0}</span>
              <span id="papers-title" className="text-white/70">
                {account?.papers === 1 ? "paper made" : "papers made"}
              </span>
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <ButtonLink href="/papers" variant="secondary" size="sm">
                my papers →
              </ButtonLink>
              <ButtonLink href="/generate" size="sm">
                build a paper ✨
              </ButtonLink>
            </div>
          </section>

          {isStaff(account) ? (
            <section aria-labelledby="staff-title" className="rounded-3xl border border-c5/40 bg-c5/10 p-6 sm:p-7">
              <p className="label text-c5">team</p>
              <h2 id="staff-title" className="mt-2 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
                admin area
              </h2>
              <p className="mt-2 text-sm text-white/70">you&apos;re {account?.roles.map((r) => r.replace("_", " ")).join(" + ")}.</p>
              <ButtonLink href="/admin" variant="white" size="sm" className="mt-4">
                open admin →
              </ButtonLink>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Panel({ title, label, tone, children }: { title: string; label: string; tone: string; children: React.ReactNode }) {
  const id = `panel-${title.replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 sm:p-8">
      <p className={cn("label", tone)}>{label}</p>
      <h2 id={id} className="mb-6 mt-2 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
        {title}
      </h2>
      {children}
    </section>
  );
}

function firstWord(name: string): string {
  const w = name.split(/\s+/)[0] ?? name;
  return w.length > 14 ? `${w.slice(0, 14)}…` : w;
}
