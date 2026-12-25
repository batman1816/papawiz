import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { unstable_cache } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { SITE } from "@/lib/site";

export type StaffRole = "admin" | "content_editor" | "reviewer";

export type SessionUser = { id: string; email: string | null };

export type Account = {
  user_id: string;
  email: string | null;
  profile: { display_name: string | null; institution: string | null; country_code: string | null } | null;
  roles: StaffRole[];
  subscription: {
    plan: string;
    plan_name: string;
    status: string;
    period_start: string | null;
    period_end: string | null;
  } | null;
  entitlements: string[];
  pending_request: {
    id: string;
    billing_period: "monthly" | "yearly";
    payment_method: string;
    transaction_ref: string;
    created_at: string;
  } | null;
  papers: number;
};

/** The signed-in user from a verified token, or null. Cached for one render. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
});

/** Redirects to sign-in (and back to `next` afterwards) when nobody is signed in. */
export async function requireUser(next: string): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

/** Account summary from the database (plan, entitlements, roles). Cached for one render. */
export const getAccount = cache(async (): Promise<Account | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_account");
  if (error || !data) return null;
  return data as Account;
});

/**
 * The signed-in person's account, or an error page. A failed read must not look like "you don't have premium".
 * Only call it when somebody is signed in.
 */
export async function loadAccount(): Promise<Account> {
  const account = await getAccount();
  if (!account) throw new Error("couldn't load the account");
  return account;
}

export function isStaff(account: Account | null, roles?: StaffRole[]): boolean {
  if (!account) return false;
  if (!roles) return account.roles.length > 0;
  return account.roles.some((r) => roles.includes(r));
}

export function hasEntitlement(account: Account | null, feature: string): boolean {
  return Boolean(account?.entitlements.includes(feature));
}

/** For staff pages. Signed-out visitors go to sign-in; signed-in non-staff get a 404. */
export async function requireStaff(next: string, roles?: StaffRole[]): Promise<Account> {
  await requireUser(next);
  const account = await getAccount();
  if (!account || !isStaff(account, roles)) notFound();
  return account;
}

/** The site's own origin for links in emails, taken from the request. */
export async function getOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return SITE.url;
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Which sign-in methods are switched on in Supabase Auth (public endpoint, cached for a minute). */
export const getAuthProviders = unstable_cache(
  async (): Promise<{ google: boolean; email: boolean; signupOpen: boolean }> => {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      });
      if (!res.ok) return { google: false, email: true, signupOpen: true };
      const s = (await res.json()) as { external?: Record<string, boolean>; disable_signup?: boolean };
      return {
        google: Boolean(s.external?.google),
        email: s.external?.email !== false,
        signupOpen: !s.disable_signup,
      };
    } catch {
      return { google: false, email: true, signupOpen: true };
    }
  },
  ["auth-providers-v1"],
  { revalidate: 60 },
);
