import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { ResetPasswordForm } from "@/features/auth/forms";
import { getUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage() {
  const user = await getUser();
  if (!user) {
    return (
      <>
        <AuthHeading eyebrow="Password" title="This link has expired">
          Password reset links work once and only for an hour. Ask for a new one and open it in this browser.
        </AuthHeading>
        <ButtonLink href="/forgot-password" className="w-full">
          Send a new link
        </ButtonLink>
      </>
    );
  }
  return (
    <>
      <AuthHeading eyebrow="Password" title="Choose a new password">
        {user.email ? `For ${user.email}.` : null}
      </AuthHeading>
      <ResetPasswordForm />
    </>
  );
}
