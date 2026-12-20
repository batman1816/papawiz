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
      <AuthHeading eyebrow="Free account" title="Create your account">
        Build as many exam papers as you like. No card needed.
      </AuthHeading>
      {!providers.signupOpen ? (
        <Notice tone="warn" className="mb-4">
          New sign-ups are paused for a moment. Please come back soon.
        </Notice>
      ) : null}
      <GoogleButton enabled={providers.google} next={next} label="Sign up with Google" />
      <OrDivider />
      <SignupForm next={next} />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        Already have an account?{" "}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
