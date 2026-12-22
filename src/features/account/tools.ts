import type { Account } from "@/lib/auth";

/** Pure helpers for the account hub and the header menu. No server-only imports, so tests and client code can use them. */

export type AiCredits = {
  limit: number | null;
  used: number;
  staff: boolean;
  left: number | null;
  today_left: number | null;
};

export type Tool = {
  key: string;
  title: string;
  blurb: string;
  href: string;
  cta: string;
  /** chapter colour variable suffix, c1..c6 */
  tone: "c1" | "c2" | "c3" | "c4" | "c5" | "c6";
  sticker: string;
  /** the entitlement a free account is missing; set = premium tool */
  feature?: string;
  ai?: boolean;
};

export const TOOLS: Tool[] = [
  { key: "paper", title: "create an exam paper", blurb: "pick a syllabus, topics, marks and time. real past-paper questions, ready in a minute. free.", href: "/generate", cta: "build a paper", tone: "c2", sticker: "wand" },
  { key: "worksheet", title: "make a worksheet", blurb: "a practice sheet on the topics you choose. choose \"worksheet\" under \"what is it?\". free.", href: "/generate", cta: "make a worksheet", tone: "c1", sticker: "pencil" },
  { key: "papers", title: "my papers", blurb: "everything you built. open, tweak, download the pdf or the teacher copy.", href: "/papers", cta: "open my papers", tone: "c5", sticker: "memo" },
  { key: "solve", title: "solve a paper with AI", blurb: "the AI writes step-by-step worked solutions under every mark scheme on your teacher copy.", href: "/solve", cta: "solve a paper", tone: "c4", sticker: "brain", feature: "ai.answers", ai: true },
  { key: "ai-questions", title: "make AI questions", blurb: "pick a question and get fresh ones that test the same skill, with answers. always labelled AI-made.", href: "/ai-questions", cta: "make questions", tone: "c6", sticker: "crystal", feature: "ai.generate", ai: true },
  { key: "check", title: "check my solved paper", blurb: "solve a paper on paper, photograph it, and the AI marks it and tells you what to fix.", href: "/check", cta: "check a paper", tone: "c3", sticker: "check", feature: "ai.grading", ai: true },
  { key: "branding", title: "my branding and templates", blurb: "your school or coaching centre's name, logo and cover page on every paper.", href: "/account/branding", cta: "open branding", tone: "c4", sticker: "sparkles", feature: "pdf.custom_branding" },
  { key: "settings", title: "settings", blurb: "your name, institution, password, sign out.", href: "/account/settings", cta: "open settings", tone: "c2", sticker: "ruler" },
];

export function isPremiumAccount(account: Account | null): boolean {
  if (!account) return false;
  return account.subscription?.plan === "premium" || account.entitlements.includes("pdf.no_platform_watermark");
}

/** Staff can use every tool (the database lets them); everyone else needs the entitlement. */
export function canUse(account: Account | null, feature: string | undefined): boolean {
  if (!feature) return true;
  if (!account) return false;
  return account.roles.length > 0 || account.entitlements.includes(feature);
}

export type MenuItem = { href: string; label: string; hint?: string };

export function accountMenuItems(opts: { premium: boolean; staff: boolean }): MenuItem[] {
  const items: MenuItem[] = [
    { href: "/account", label: "account home" },
    { href: "/papers", label: "my papers" },
    { href: "/solve", label: "solve with AI" },
    { href: "/ai-questions", label: "AI questions" },
    { href: "/check", label: "check my paper" },
    { href: "/account/branding", label: "branding" },
    { href: "/account/settings", label: "settings" },
  ];
  if (!opts.premium) items.push({ href: "/upgrade", label: "upgrade to premium" });
  if (opts.staff) items.push({ href: "/admin", label: "admin" });
  return items;
}

/** What to call the person in the header: name, else the part of the email before @, else "you". */
export function displayName(account: Account | null, email: string | null): string {
  const name = account?.profile?.display_name?.trim();
  if (name) return name;
  const local = (account?.email ?? email ?? "").split("@")[0]?.trim();
  return local || "you";
}

export function initialOf(name: string): string {
  const ch = Array.from(name.trim())[0];
  return ch ? ch.toUpperCase() : "?";
}

export function firstWord(name: string): string {
  const w = name.split(/\s+/)[0] ?? name;
  return w.length > 14 ? `${w.slice(0, 14)}…` : w;
}

export type CreditsView = {
  /** "187 credits left" or "premium only" */
  headline: string;
  /** 0..100 of the month used, or null when there is no meter */
  percentUsed: number | null;
  used: number;
  limit: number | null;
  left: number | null;
  today: string | null;
};

/** Words and numbers for the credits meter. `entitled` = may use AI at all. */
export function creditsView(c: AiCredits | null, entitled: boolean): CreditsView {
  if (!entitled) return { headline: "premium only", percentUsed: null, used: 0, limit: null, left: null, today: null };
  if (!c) return { headline: "credits unavailable right now", percentUsed: null, used: 0, limit: null, left: null, today: null };
  const today = c.today_left === null ? null : c.today_left === 0 ? "today's shared allowance is used up (back at 6am Bangladesh time)" : `${c.today_left} AI calls left in today's shared allowance`;
  if (c.staff || c.limit === null || c.left === null) {
    return { headline: c.staff ? "no monthly cap for the team" : "no monthly cap", percentUsed: null, used: c.used, limit: null, left: null, today };
  }
  const pct = c.limit > 0 ? Math.min(100, Math.max(0, Math.round((c.used / c.limit) * 100))) : 100;
  return { headline: `${c.left} ${c.left === 1 ? "credit" : "credits"} left`, percentUsed: pct, used: c.used, limit: c.limit, left: c.left, today };
}

/** Short form for the header menu. */
export function creditsShort(c: AiCredits | null, entitled: boolean): string {
  if (!entitled) return "AI credits: premium only";
  if (!c) return "AI credits: –";
  if (c.staff || c.left === null) return "AI credits: no cap";
  return `AI credits: ${c.left} left`;
}
