"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrigin } from "@/lib/auth";
import { safeNext } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

export type AuthField = "name" | "email" | "password" | "terms";

export type AuthState = {
  error?: string;
  fieldErrors?: Partial<Record<AuthField, string>>;
  /** A confirmation or reset email was sent to this address. */
  sent?: boolean;
  email?: string;
  /** What was typed in the sign-up form, so a refused form keeps it. */
  name?: string;
  terms?: boolean;
  /** Sign-in was refused because the email address is not confirmed yet. */
  unconfirmed?: boolean;
  notice?: string;
};

const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address." }).max(254));
const newPassword = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(72, "Use 72 characters or fewer.");

function fieldErrors(error: z.ZodError): AuthState["fieldErrors"] {
  const out: AuthState["fieldErrors"] = {};
  for (const issue of error.issues) {
    const key = issue.path[0] as AuthField | undefined;
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

function callbackUrl(origin: string, next: string) {
  return `${origin}/auth/callback?next=${encodeURIComponent(next)}`;
}

function rateLimited(error: { status?: number; code?: string }) {
  return error.status === 429 || error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit";
}

export async function signInAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = z
    .object({ email: emailSchema, password: z.string().min(1, "Enter your password.") })
    .safeParse({ email: form.get("email"), password: form.get("password") });
  const typedEmail = String(form.get("email") ?? "");
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), email: typedEmail };

  const next = safeNext(form.get("next"));
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "email_not_confirmed") {
      return {
        unconfirmed: true,
        email: parsed.data.email,
        error: "Please confirm your email address first. We sent you a link when you signed up.",
      };
    }
    if (error.code === "invalid_credentials") return { error: "That email and password don't match.", email: typedEmail };
    if (rateLimited(error)) return { error: "Too many attempts. Please wait a minute and try again.", email: typedEmail };
    return { error: "We couldn't sign you in just now. Please try again.", email: typedEmail };
  }
  revalidatePath("/", "layout");
  redirect(next);
}

export async function signUpAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = z
    .object({
      name: z.string().trim().min(1, "Enter your name.").max(80, "Use 80 characters or fewer."),
      email: emailSchema,
      password: newPassword,
      terms: z.literal("on", { error: "Please accept the terms to continue." }),
    })
    .safeParse({
      name: form.get("name"),
      email: form.get("email"),
      password: form.get("password"),
      terms: form.get("terms") ?? undefined,
    });
  const typedEmail = String(form.get("email") ?? "");
  const typed = { email: typedEmail, name: String(form.get("name") ?? ""), terms: form.get("terms") === "on" };
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), ...typed };

  const next = safeNext(form.get("next"));
  const origin = await getOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: callbackUrl(origin, next),
      data: { display_name: parsed.data.name, full_name: parsed.data.name },
    },
  });
  if (error) {
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      return { error: "There is already an account with this email. Sign in instead.", ...typed };
    }
    if (error.code === "weak_password") return { fieldErrors: { password: "Choose a stronger password." }, ...typed };
    if (error.code === "signup_disabled") return { error: "New sign-ups are paused right now. Please try again later.", ...typed };
    if (rateLimited(error)) {
      return { error: "We've sent a lot of emails in the last hour. Please try again a little later.", ...typed };
    }
    return { error: "We couldn't create your account just now. Please try again.", ...typed };
  }
  if (data.session) {
    // Email confirmation is switched off in Supabase: the user is already signed in.
    revalidatePath("/", "layout");
    redirect(next);
  }
  return { sent: true, email: parsed.data.email };
}

export async function resendConfirmationAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = emailSchema.safeParse(form.get("email"));
  if (!parsed.success) return { error: "Enter a valid email address." };
  const next = safeNext(form.get("next"));
  const origin = await getOrigin();
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data,
    options: { emailRedirectTo: callbackUrl(origin, next) },
  });
  if (error && rateLimited(error)) return { error: "Please wait a minute before asking for another email.", email: parsed.data };
  if (error) return { error: "We couldn't send the email just now. Please try again.", email: parsed.data };
  return { sent: true, email: parsed.data, notice: "We sent a new confirmation link." };
}

export async function forgotPasswordAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = emailSchema.safeParse(form.get("email"));
  if (!parsed.success) return { fieldErrors: { email: "Enter a valid email address." }, email: String(form.get("email") ?? "") };
  const origin = await getOrigin();
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: callbackUrl(origin, "/reset-password"),
  });
  if (error && rateLimited(error)) return { error: "Please wait a minute before asking for another email.", email: parsed.data };
  // Same answer whether or not the account exists, so the form can't be used to look up emails.
  return { sent: true, email: parsed.data };
}

export async function updatePasswordAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = newPassword.safeParse(form.get("password"));
  if (!parsed.success) return { fieldErrors: { password: parsed.error.issues[0]?.message ?? "Choose another password." } };
  if (form.get("password") !== form.get("confirm")) return { fieldErrors: { password: "The two passwords don't match." } };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { error: "Your reset link has expired. Ask for a new one." };
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) {
    if (error.code === "same_password") return { fieldErrors: { password: "That's your current password. Choose a new one." } };
    if (error.code === "weak_password") return { fieldErrors: { password: "Choose a stronger password." } };
    return { error: "We couldn't change your password just now. Please try again." };
  }
  revalidatePath("/", "layout");
  redirect("/account?updated=password");
}

export async function googleSignInAction(form: FormData): Promise<void> {
  const next = safeNext(form.get("next"));
  const origin = await getOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callbackUrl(origin, next) },
  });
  if (error || !data.url) redirect(`/login?error=google&next=${encodeURIComponent(next)}`);
  redirect(data.url);
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}
