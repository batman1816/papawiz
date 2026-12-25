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
  key: "check" | "solve" | "similar";
  title: string;
  /** One plain sentence: what goes in and what comes out. */
  blurb: string;
  href: string;
  cta: string;
  /** chapter colour variable suffix, c1..c6 */
  tone: "c2" | "c4" | "c6";
  sticker: string;
  /** the entitlement a free account is missing */
  feature: string;
  /** what one use costs, in words */
  cost: string;
};

/** The three AI tools, in the order a student meets them. Used on /ai and, in short form, on /account. */
export const AI_TOOLS: readonly Tool[] = [
  { key: "check", title: "check my answers", blurb: "take photos of your finished paper and get a mark for each question, why you lost marks, and what to practise.", href: "/check", cta: "check my answers", tone: "c2", sticker: "check", feature: "ai.grading", cost: "3 credits a paper" },
  { key: "solve", title: "worked solutions", blurb: "pick one of your papers and get step-by-step solutions added to its teacher copy.", href: "/solve", cta: "get worked solutions", tone: "c4", sticker: "pencil", feature: "ai.answers", cost: "1 credit a question" },
  { key: "similar", title: "similar questions", blurb: "ran out of questions? pick a past-paper one and get new ones that test the same skill, with answers.", href: "/ai-questions", cta: "get similar questions", tone: "c6", sticker: "crystal", feature: "ai.generate", cost: "1 credit a new question" },
];

export function isPremiumAccount(account: Account | null): boolean {
  if (!account) return false;
  return account.subscription?.plan === "premium" || account.entitlements.includes("pdf.no_platform_watermark");
}

/** May this account use any of the AI tools? */
export function hasAi(account: Account | null): boolean {
  return AI_TOOLS.some((t) => canUse(account, t.feature));
}

/** Staff can use every tool (the database lets them); everyone else needs the entitlement. */
export function canUse(account: Account | null, feature: string | undefined): boolean {
  if (!feature) return true;
  if (!account) return false;
  return account.roles.length > 0 || account.entitlements.includes(feature);
}

export type MenuItem = { href: string; label: string; hint?: string };

/** Short on purpose: past papers, make a paper and pricing are in the main menu, and the AI tools share one page. */
export function accountMenuItems(opts: { premium: boolean; staff: boolean }): MenuItem[] {
  const items: MenuItem[] = [
    { href: "/account", label: "my account" },
    { href: "/papers", label: "my papers" },
    { href: "/ai", label: "AI help" },
    { href: "/account/settings", label: "settings" },
  ];
  if (!opts.premium) items.push({ href: "/upgrade", label: "get premium" });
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
    return { headline: c.staff ? "no monthly limit for the team" : "no monthly limit", percentUsed: null, used: c.used, limit: null, left: null, today };
  }
  const pct = c.limit > 0 ? Math.min(100, Math.max(0, Math.round((c.used / c.limit) * 100))) : 100;
  return { headline: `${c.left} ${c.left === 1 ? "credit" : "credits"} left`, percentUsed: pct, used: c.used, limit: c.limit, left: c.left, today };
}

/** Short form for the header menu. */
export function creditsShort(c: AiCredits | null, entitled: boolean): string {
  if (!entitled) return "AI credits: premium only";
  if (!c) return "AI credits: –";
  if (c.staff || c.left === null) return "AI credits: no limit";
  return `AI credits: ${c.left} left`;
}
