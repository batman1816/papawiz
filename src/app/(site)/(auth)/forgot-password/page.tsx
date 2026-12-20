import type { Metadata } from "next";
import Link from "next/link";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { ForgotPasswordForm } from "@/features/auth/forms";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading eyebrow="it happens" title="reset password" sticker="lock">
        drop the email you signed up with and we'll send you a link to pick a new password.
      </AuthHeading>
      <ForgotPasswordForm />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        remembered it?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          back to sign in
        </Link>
      </p>
    </>
  );
}
