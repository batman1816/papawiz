import type { Metadata } from "next";
import Link from "next/link";
import { MegaHeader } from "@/components/ui/mega-header";
import { Notice } from "@/components/ui/misc";
import { ProfileForm } from "@/features/account/ProfileForm";
import { countryOptions } from "@/features/account/countries";
import { ResetPasswordForm } from "@/features/auth/forms";
import { getAccount, requireUser } from "@/lib/auth";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Account settings" };

export default async function SettingsPage() {
  const user = await requireUser("/account/settings");
  const account = await getAccount();
  const email = account?.email ?? user.email;

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-16 md:px-6 md:py-20">
      <Link href="/account" className="text-sm text-c6 underline underline-offset-4">
        ← back to your account
      </Link>
      <MegaHeader label="settings" title="settings" sticker="ruler" tone="c2" size="md" className="mt-6">
        signed in as <span className="break-all text-white">{email ?? "you"}</span>.
      </MegaHeader>

      {!account ? (
        <Notice tone="danger" role="alert" className="mt-8">
          we couldn&apos;t load your account details just now. refresh in a minute.
        </Notice>
      ) : null}

      <div className="mt-8 space-y-5">
        <Panel title="profile" label="about you" tone="text-c2">
          <ProfileForm email={email} profile={account?.profile ?? null} countries={countryOptions()} />
        </Panel>

        <Panel title="password" label="security" tone="text-c5">
          <p className="mb-5 text-sm text-white/60">pick a new one (8+ characters). signed in with google? this adds a password too.</p>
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
            from the email on this account and we&apos;ll delete it and your saved papers for good (photos of solved papers are already deleted within 7 days).
          </p>
        </Panel>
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
