import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice } from "@/components/ui/misc";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { GoogleButton, LoginForm } from "@/features/auth/forms";
import { getAuthProviders, getUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";
import { HOME_AFTER_LOGIN, safeNext } from "@/lib/site";

export const metadata: Metadata = { title: "Sign in", description: "Sign in to PapaWiz to get back to your saved papers." };

const errors: Record<string, string> = {
  google: "google sign-in didn't work. try again, or use your email.",
  expired: "that link has expired or was already used. sign in, or ask for a new link.",
  callback: "that link didn't work. sign in with your email and password.",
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
        {next === HOME_AFTER_LOGIN ? "your papers are right where you left them." : "sign in and you go straight back to where you were."}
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
      <GoogleButton enabled={providers.google} next={next} />
      <LoginForm next={next} />
      <p className="mt-5 border-t border-line pt-4 text-sm text-muted">
        new here?{" "}
        <Link href={`/signup?next=${encodeURIComponent(next)}`} className="inline-block py-2.5 font-medium text-accent underline underline-offset-2">
          make a free account
        </Link>
      </p>
    </>
  );
}
