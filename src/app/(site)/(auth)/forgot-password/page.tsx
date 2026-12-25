import type { Metadata } from "next";
import Link from "next/link";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { ForgotPasswordForm } from "@/features/auth/forms";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading eyebrow="forgot it?" title="reset password" sticker="lock">
        type the email you signed up with and we'll send you a link to choose a new password.
      </AuthHeading>
      <ForgotPasswordForm />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        remembered it?{" "}
        <Link href="/login" className="inline-block py-2.5 font-medium text-accent underline underline-offset-2">
          back to sign in
        </Link>
      </p>
    </>
  );
}
