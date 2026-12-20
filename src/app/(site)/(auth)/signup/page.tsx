import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice } from "@/components/ui/misc";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { GoogleButton, OrDivider, SignupForm } from "@/features/auth/forms";
import { getAuthProviders, getUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";
import { safeNext } from "@/lib/site";

export const metadata: Metadata = { title: "Create a free account" };

export default async function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const next = safeNext(first(sp.next));
  if (await getUser()) redirect(next);
  const providers = await getAuthProviders();

  return (
    <>
      <AuthHeading eyebrow="free forever" title="start free" sticker="rocket">
        build as many exam papers as you want. no card, no cap.
      </AuthHeading>
      {!providers.signupOpen ? (
        <Notice tone="warn" className="mb-4">
          sign-ups are paused for a sec. come back soon.
        </Notice>
      ) : null}
      <GoogleButton enabled={providers.google} next={next} label="sign up with google" />
      <OrDivider />
      <SignupForm next={next} />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        already in?{" "}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:underline">
          sign in →
        </Link>
      </p>
    </>
  );
}
