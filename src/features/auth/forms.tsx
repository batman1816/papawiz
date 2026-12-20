"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  forgotPasswordAction,
  googleSignInAction,
  resendConfirmationAction,
  signInAction,
  signUpAction,
  updatePasswordAction,
  type AuthState,
} from "./actions";

const initial: AuthState = {};

function invalid(error?: string) {
  return error ? { "aria-invalid": true as const } : {};
}

export function GoogleButton({ enabled, next, label = "Continue with Google" }: { enabled: boolean; next: string; label?: string }) {
  return (
    <form action={googleSignInAction}>
      <input type="hidden" name="next" value={next} />
      <SubmitButton variant="secondary" className="w-full" disabled={!enabled} pendingLabel="Opening Google…">
        <GoogleLogo />
        {label}
      </SubmitButton>
      {!enabled ? (
        <p className="mt-2 text-center text-[13px] text-muted">Google sign-in is being switched on. Use your email for now.</p>
      ) : null}
    </form>
  );
}

export function OrDivider() {
  return (
    <div className="my-6 flex items-center gap-3" aria-hidden="true">
      <span className="h-px flex-1 bg-line" />
      <span className="eyebrow">or</span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState(signInAction, initial);
  return (
    <div className="space-y-4">
      {state.error ? (
        <Notice tone="danger" role="alert">
          {state.error}
        </Notice>
      ) : null}
      {state.unconfirmed && state.email ? <ResendConfirmation email={state.email} next={next} /> : null}
      <form action={action} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.email}
            {...invalid(state.fieldErrors?.email)}
          />
        </Field>
        <Field
          label="Password"
          htmlFor="password"
          error={state.fieldErrors?.password}
          aside={
            <Link href="/forgot-password" className="text-[13px] text-accent hover:underline">
              Forgot password?
            </Link>
          }
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            {...invalid(state.fieldErrors?.password)}
          />
        </Field>
        <SubmitButton className="w-full" pendingLabel="Signing in…">
          Sign in
        </SubmitButton>
      </form>
    </div>
  );
}

export function SignupForm({ next }: { next: string }) {
  const [state, action] = useActionState(signUpAction, initial);
  if (state.sent && state.email) return <CheckEmail email={state.email} next={next} />;
  return (
    <div className="space-y-4">
      {state.error ? (
        <Notice tone="danger" role="alert">
          {state.error}
        </Notice>
      ) : null}
      <form action={action} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <Field label="Your name" htmlFor="name" error={state.fieldErrors?.name}>
          <Input id="name" name="name" autoComplete="name" required maxLength={80} {...invalid(state.fieldErrors?.name)} />
        </Field>
        <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.email}
            {...invalid(state.fieldErrors?.email)}
          />
        </Field>
        <Field label="Password" htmlFor="password" error={state.fieldErrors?.password} hint="At least 8 characters.">
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            {...invalid(state.fieldErrors?.password)}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <label className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-2">
            <input type="checkbox" name="terms" className="mt-0.5 size-4 accent-[#1e3a5f]" required />
            <span>
              I agree to the{" "}
              <Link href="/terms" className="text-accent underline underline-offset-2" target="_blank">
                Terms
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="text-accent underline underline-offset-2" target="_blank">
                Privacy Policy
              </Link>
              .
            </span>
          </label>
          {state.fieldErrors?.terms ? <p className="text-[13px] text-danger">{state.fieldErrors.terms}</p> : null}
        </div>
        <SubmitButton className="w-full" pendingLabel="Creating your account…">
          Create account
        </SubmitButton>
      </form>
    </div>
  );
}

function CheckEmail({ email, next }: { email: string; next: string }) {
  return (
    <div className="space-y-5" role="status">
      <div className="rounded-lg border border-line bg-white p-6">
        <p className="eyebrow">Almost there</p>
        <h2 className="mt-2 text-2xl">Check your email</h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-2">
          We sent a confirmation link to <strong className="font-medium text-ink">{email}</strong>. Open it to
          finish creating your account. For the smoothest sign-in, open it in this browser.
        </p>
      </div>
      <ResendConfirmation email={email} next={next} />
    </div>
  );
}

function ResendConfirmation({ email, next }: { email: string; next: string }) {
  const [state, action] = useActionState(resendConfirmationAction, initial);
  return (
    <form action={action} className="text-sm text-muted">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="next" value={next} />
      {state.notice ? (
        <p className="text-success" role="status">
          {state.notice} Check your inbox and spam folder.
        </p>
      ) : (
        <p>
          No email after a few minutes? Check your spam folder, or{" "}
          <SubmitButton variant="link" className="h-auto p-0 align-baseline" pendingLabel="sending…">
            send it again
          </SubmitButton>
          .
        </p>
      )}
      {state.error ? <p className="mt-1 text-danger">{state.error}</p> : null}
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, initial);
  if (state.sent && state.email) {
    return (
      <div className="rounded-lg border border-line bg-white p-6" role="status">
        <p className="eyebrow">Email sent</p>
        <h2 className="mt-2 text-2xl">Check your inbox</h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-2">
          If there is an account for <strong className="font-medium text-ink">{state.email}</strong>, we have sent it a
          link to choose a new password. The link works once and expires after an hour.
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error ? (
        <Notice tone="danger" role="alert">
          {state.error}
        </Notice>
      ) : null}
      <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
          {...invalid(state.fieldErrors?.email)}
        />
      </Field>
      <SubmitButton className="w-full" pendingLabel="Sending…">
        Send reset link
      </SubmitButton>
    </form>
  );
}

export function ResetPasswordForm() {
  const [state, action] = useActionState(updatePasswordAction, initial);
  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error ? (
        <Notice tone="danger" role="alert">
          {state.error}
        </Notice>
      ) : null}
      <Field label="New password" htmlFor="password" error={state.fieldErrors?.password} hint="At least 8 characters.">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          {...invalid(state.fieldErrors?.password)}
        />
      </Field>
      <Field label="Type it again" htmlFor="confirm">
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} />
      </Field>
      <SubmitButton className="w-full" pendingLabel="Saving…">
        Save new password
      </SubmitButton>
    </form>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 18 18" className="size-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"
      />
      <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33Z" />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  );
}
