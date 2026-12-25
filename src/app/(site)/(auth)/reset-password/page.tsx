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
        <AuthHeading eyebrow="reset link" title="link expired" sticker="hourglass">
          reset links work once and only for an hour. ask for a new one and open it in this browser.
        </AuthHeading>
        <ButtonLink href="/forgot-password" className="w-full">
          send a new link
        </ButtonLink>
      </>
    );
  }
  return (
    <>
      <AuthHeading eyebrow="almost done" title="new password" sticker="lock">
        {user.email ? `For ${user.email}.` : null}
      </AuthHeading>
      <ResetPasswordForm />
    </>
  );
}
