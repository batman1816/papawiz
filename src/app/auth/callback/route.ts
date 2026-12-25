import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

/**
 * Where Supabase sends people back after Google sign-in, an email confirmation link or a
 * password reset link (PKCE flow: a one-time code in the query string).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  const errorCode = url.searchParams.get("error_code") ?? url.searchParams.get("error");

  if (errorCode) {
    const reason = errorCode === "otp_expired" ? "expired" : "callback";
    return NextResponse.redirect(new URL(`/login?error=${reason}&next=${encodeURIComponent(next)}`, url.origin));
  }

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      // Copy the name from the sign-up form or Google into the profile, once.
      const meta = data.user.user_metadata ?? {};
      const name = [meta.display_name, meta.full_name, meta.name].find((v) => typeof v === "string" && v.trim());
      if (name) {
        await supabase
          .from("profiles")
          .update({ display_name: String(name).trim().slice(0, 80) })
          .eq("id", data.user.id)
          .is("display_name", null);
      }
      return NextResponse.redirect(new URL(next, url.origin));
    }
    // The link was opened in another browser (no PKCE verifier here). Supabase has already
    // confirmed the email address at this point, so signing in works.
    return NextResponse.redirect(new URL(`/login?confirmed=1&next=${encodeURIComponent(next)}`, url.origin));
  }

  return NextResponse.redirect(new URL(`/login?error=callback&next=${encodeURIComponent(next)}`, url.origin));
}
