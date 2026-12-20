import type { Metadata } from "next";
import Link from "next/link";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { ForgotPasswordForm } from "@/features/auth/forms";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading eyebrow="Password" title="Reset your password">
        Enter the email address you signed up with and we will send you a link to choose a new password.
      </AuthHeading>
      <ForgotPasswordForm />
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        Remembered it?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
