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
  google: "google sign-in didn't work. try again, or use your email.",
  expired: "that link expired or was already used. sign in, or ask for a new one.",
  callback: "something went wrong with that link. just sign in.",
};

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const next = safeNext(first(sp.next));
  if (await getUser()) redirect(next);
  const providers = await getAuthProviders();
  const error = first(sp.error);

  return (
    <>
      <AuthHeading eyebrow="welcome back 👋" title="sign in" sticker="wave">
        your papers are right where you left them.
      </AuthHeading>
      <div className="space-y-4">
        {first(sp.confirmed) ? (
          <Notice tone="success" role="status">
            email confirmed ✅ sign in to continue.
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
        new here?{" "}
        <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:underline">
          make a free account →
        </Link>
      </p>
    </>
  );
}
