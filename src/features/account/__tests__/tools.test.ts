import { describe, expect, it } from "vitest";
import type { Account } from "@/lib/auth";
import { ENTITLEMENT_WORDS } from "@/features/billing/money";
import { AI_TOOLS, accountMenuItems, canUse, creditsShort, creditsView, displayName, hasAi, initialOf, isPremiumAccount } from "../tools";

const base: Account = {
  user_id: "u1",
  email: "sam.rahman@example.com",
  profile: null,
  roles: [],
  subscription: null,
  entitlements: [],
  pending_request: null,
  papers: 0,
};
const premium: Account = { ...base, subscription: { plan: "premium", plan_name: "Premium", status: "active", period_start: null, period_end: null }, entitlements: ["ai.answers", "ai.generate", "ai.grading", "pdf.no_platform_watermark"] };

describe("account menu", () => {
  it("shows upgrade only for free accounts and admin only for staff", () => {
    const free = accountMenuItems({ premium: false, staff: false }).map((i) => i.href);
    expect(free).toContain("/upgrade");
    expect(free).not.toContain("/admin");
    const staff = accountMenuItems({ premium: true, staff: true }).map((i) => i.href);
    expect(staff).not.toContain("/upgrade");
    expect(staff).toContain("/admin");
  });
  it("stays short, with one AI help link instead of each AI tool", () => {
    const hrefs = accountMenuItems({ premium: true, staff: false }).map((i) => i.href);
    expect(hrefs).toEqual(["/account", "/papers", "/ai", "/account/settings"]);
    for (const h of ["/past-papers", "/generate", "/pricing", "/check", "/solve", "/ai-questions"]) expect(hrefs).not.toContain(h);
  });
});

describe("plan + entitlements", () => {
  it("detects premium", () => {
    expect(isPremiumAccount(null)).toBe(false);
    expect(isPremiumAccount(base)).toBe(false);
    expect(isPremiumAccount(premium)).toBe(true);
  });
  it("lets staff use every tool, free accounts only the free ones", () => {
    expect(canUse(base, undefined)).toBe(true);
    expect(canUse(base, "ai.answers")).toBe(false);
    expect(canUse(premium, "ai.grading")).toBe(true);
    expect(canUse({ ...base, roles: ["admin"] }, "ai.grading")).toBe(true);
  });
  it("the AI tools each have a real page, one sentence and a locked state for free accounts", () => {
    expect(AI_TOOLS.map((t) => t.href)).toEqual(["/check", "/solve", "/ai-questions"]);
    for (const t of AI_TOOLS) {
      expect(t.blurb.match(/\./g)).toHaveLength(1);
      expect(canUse(base, t.feature)).toBe(false);
      expect(canUse(premium, t.feature)).toBe(true);
    }
    expect(hasAi(null)).toBe(false);
    expect(hasAi(base)).toBe(false);
    expect(hasAi(premium)).toBe(true);
  });
  it("has plain words for ai.grading and no 'soon' anywhere", () => {
    expect(ENTITLEMENT_WORDS["ai.grading"]?.text).toMatch(/photos/);
    expect(ENTITLEMENT_WORDS["ai.monthly_credits"]?.text).toContain("200");
    expect(JSON.stringify(ENTITLEMENT_WORDS)).not.toMatch(/soon/i);
  });
});

describe("names", () => {
  it("falls back from name to email to 'you'", () => {
    expect(displayName({ ...base, profile: { display_name: " Sam Rahman ", institution: null, country_code: null } }, null)).toBe("Sam Rahman");
    expect(displayName(base, null)).toBe("sam.rahman");
    expect(displayName(null, "a@b.c")).toBe("a");
    expect(displayName(null, null)).toBe("you");
    expect(initialOf("sam")).toBe("S");
    expect(initialOf("")).toBe("?");
  });
});

describe("credits", () => {
  const c = { limit: 200, used: 50, staff: false, left: 150, today_left: 12 };
  it("builds the meter for premium", () => {
    const v = creditsView(c, true);
    expect(v.headline).toBe("150 credits left");
    expect(v.percentUsed).toBe(25);
    expect(v.today).toContain("12");
  });
  it("handles free, staff, empty and used-up", () => {
    expect(creditsView(null, false).headline).toBe("premium only");
    expect(creditsView({ ...c, staff: true, left: null }, true).percentUsed).toBeNull();
    expect(creditsView(null, true).headline).toMatch(/unavailable/);
    expect(creditsView({ ...c, left: 0, used: 200, today_left: 0 }, true).today).toMatch(/used up/);
    expect(creditsView({ ...c, left: 1 }, true).headline).toBe("1 credit left");
  });
  it("has a short header line", () => {
    expect(creditsShort(c, true)).toBe("AI credits: 150 left");
    expect(creditsShort(c, false)).toMatch(/premium/);
    expect(creditsShort(null, true)).toBe("AI credits: –");
  });
});
