import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice } from "@/components/ui/misc";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { GoogleButton, LoginForm, OrDivider } from "@/features/auth/forms";
import { getAuthProviders, getUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";
import { safeNext } from "@/lib/site";

export const metadata: Metadata = { title: "Sign in" };

const errors: Record<string, string> = {
  google: "Google sign-in didn't work. Please try again, or use your email.",
  expired: "That link has expired or was already used. Sign in, or ask for a new link.",
  callback: "Something went wrong with that link. Please sign in.",
};

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const next = safeNext(first(sp.next));
  if (await getUser()) redirect(next);
  const providers = await getAuthProviders();
  const error = first(sp.error);

  return (
    <>
      <AuthHeading eyebrow="Welcome back" title="Sign in">
        Build, save and download your exam papers.
      </AuthHeading>
      <div className="space-y-4">
        {first(sp.confirmed) ? (
          <Notice tone="success" role="status">
            Your email address is confirmed. Sign in to continue.
          </Notice>
        ) : null}
        {error && errors[error] ? (
          <Notice tone="danger" role="alert">
            {errors[error]}
          </Notice>
        ) : null}
      </div>
      <div className="mt-4">
        <GoogleButton enabled={providers.google} next={next} />
      </div>
      <OrDivider />
      <LoginForm next={next} />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        New to PapaWiz?{" "}
        <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:underline">
          Create a free account
        </Link>
      </p>
    </>
  );
}
