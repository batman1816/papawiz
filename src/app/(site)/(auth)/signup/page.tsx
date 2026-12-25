import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice } from "@/components/ui/misc";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { GoogleButton, SignupForm } from "@/features/auth/forms";
import { getAuthProviders, getUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";
import { HOME_AFTER_LOGIN, safeNext } from "@/lib/site";

export const metadata: Metadata = { title: "Create a free account", description: "Make a free PapaWiz account to build and save exam papers from real past-paper questions." };

export default async function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const next = safeNext(first(sp.next));
  if (await getUser()) redirect(next);
  const providers = await getAuthProviders();

  return (
    <>
      <AuthHeading eyebrow="free forever" title="start free" sticker="rocket">
        {next === HOME_AFTER_LOGIN ? "make, save and download exam papers. no card, no cap." : "make a free account and you go straight back to where you were. no card, no cap."}
      </AuthHeading>
      {!providers.signupOpen ? (
        <Notice tone="warn" className="mb-4">
          new sign-ups are paused at the moment. please try again later.
        </Notice>
      ) : null}
      <GoogleButton enabled={providers.google} next={next} />
      <SignupForm next={next} />
      <p className="mt-5 border-t border-line pt-4 text-sm text-muted">
        already have an account?{" "}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="inline-block py-2.5 font-medium text-accent underline underline-offset-2">
          sign in
        </Link>
      </p>
    </>
  );
}
