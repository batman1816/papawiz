import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { getPublicSettings } from "@/lib/public-data";
import { taka } from "./money";

/**
 * What a premium tool shows to everyone who can't use it yet: what it does, what it costs, one button.
 * Signed-out visitors see the same card (instead of a bare sign-in page), plus a sign-in link for people who already pay.
 */
export async function PremiumLock({ points, signedIn, next }: { points: string[]; signedIn: boolean; next: string }) {
  const { prices } = await getPublicSettings();
  return (
    <section aria-labelledby="lock-title" className="max-w-3xl rounded-3xl border border-c4/50 bg-c4/10 p-6 sm:p-8">
      <h2 id="lock-title" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
        this tool is part of premium
      </h2>
      <ul className="mt-4 space-y-2.5 text-[17px] leading-snug text-white/85">
        {points.map((p) => (
          <li key={p} className="flex gap-3">
            <span aria-hidden="true" className="text-c4">
              ✓
            </span>
            {p}
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <ButtonLink href={signedIn ? "/upgrade" : "/pricing"} size="lg">
          {signedIn ? "get premium" : "see premium"}
        </ButtonLink>
        <p className="text-white/70">
          {taka(prices.premium.monthly)} a month. it never renews by itself.
        </p>
      </div>
      <p className="mt-6 border-t border-white/10 pt-4 text-[15px] text-white/65">
        {signedIn ? null : (
          <>
            already have premium?{" "}
            <Link href={`/login?next=${encodeURIComponent(next)}`} className="inline-block py-2.5 font-semibold text-c6 underline underline-offset-4">
              sign in
            </Link>
            .{" "}
          </>
        )}
        past papers and making your own papers are free.{" "}
        <Link href="/past-papers" className="inline-block py-2.5 font-semibold text-c6 underline underline-offset-4">
          find past papers
        </Link>
      </p>
    </section>
  );
}
