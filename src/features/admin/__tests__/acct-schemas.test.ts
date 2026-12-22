import { describe, expect, it } from "vitest";
import { friendlyDbError, ADMIN_ONLY } from "@/lib/action-state";
import { daysUntil, formatBytes } from "@/lib/format-date";
import { profileSchema } from "@/features/account/schemas";
import { upgradeSchema } from "@/features/billing/schemas";
import { payableMethods, yearlyPerMonth, yearlySavingPercent } from "@/features/billing/money";
import { contactSchema } from "@/features/contact/schemas";
import { grantPremiumSchema, invitePremiumSchema, parseEmails, methodRowsFromForm, paymentSchema, pricesSchema, noticeSchema } from "@/features/admin/schemas";

const prices = { currency: "BDT", premium: { monthly: 299, yearly: 2499 } };

describe("billing", () => {
  it("works out yearly maths", () => {
    expect(yearlyPerMonth(prices)).toBe(208);
    expect(yearlySavingPercent(prices)).toBe(30);
    expect(yearlySavingPercent({ ...prices, premium: { monthly: 100, yearly: 1200 } })).toBe(0);
  });
  it("only offers methods with an account", () => {
    const m = payableMethods([
      { id: "bkash", name: "bKash", account: "017", kind: "Send Money" },
      { id: "nagad", name: "Nagad", account: "  ", kind: "" },
    ]);
    expect(m.map((x) => x.id)).toEqual(["bkash"]);
  });
  it("validates the premium request", () => {
    const ok = upgradeSchema.safeParse({ period: "yearly", method: "bkash", transaction_ref: " 9F7K2LQ8XA ", payer_account: "", note: "" });
    expect(ok.success && ok.data.transaction_ref).toBe("9F7K2LQ8XA");
    expect(upgradeSchema.safeParse({ period: "weekly", method: "bkash", transaction_ref: "abcd", payer_account: "", note: "" }).success).toBe(false);
    expect(upgradeSchema.safeParse({ period: "monthly", method: "bkash", transaction_ref: "abc", payer_account: "", note: "" }).success).toBe(false);
    expect(upgradeSchema.safeParse({ period: "monthly", method: "BKash!", transaction_ref: "abcd", payer_account: "", note: "" }).success).toBe(false);
    expect(upgradeSchema.safeParse({ period: "monthly", method: "bkash", transaction_ref: "x".repeat(65), payer_account: "", note: "" }).success).toBe(false);
  });
});

describe("profile + contact", () => {
  it("accepts known countries and blanks", () => {
    expect(profileSchema.safeParse({ display_name: "Rafi", institution: "", country_code: "bd" }).data?.country_code).toBe("BD");
    expect(profileSchema.safeParse({ display_name: "", institution: "", country_code: "" }).success).toBe(true);
    expect(profileSchema.safeParse({ display_name: "", institution: "", country_code: "XX" }).success).toBe(false);
    expect(profileSchema.safeParse({ display_name: "a\nb", institution: "", country_code: "" }).success).toBe(false);
  });
  it("checks contact messages like the database does", () => {
    const base = { name: "Rafi", email: "Rafi@Example.com", topic: "billing", message: "hello there, quick question" };
    expect(contactSchema.safeParse(base).data?.email).toBe("rafi@example.com");
    expect(contactSchema.safeParse({ ...base, message: "short" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...base, topic: "spam" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...base, email: "nope" }).success).toBe(false);
  });
});

describe("admin settings", () => {
  it("validates prices", () => {
    expect(pricesSchema.safeParse({ currency: "bdt", monthly: "299", yearly: "2499", confirmed_by_owner: false }).success).toBe(true);
    expect(pricesSchema.safeParse({ currency: "BDT", monthly: "299", yearly: "200", confirmed_by_owner: false }).success).toBe(false);
    expect(pricesSchema.safeParse({ currency: "BDT", monthly: "", yearly: "2499", confirmed_by_owner: false }).success).toBe(false);
  });
  it("reads payment rows and rejects bad or duplicate ids", () => {
    const f = new FormData();
    for (const [id, name, account, kind] of [
      ["bkash", "bKash", "017", "Send Money"],
      ["", "", "", ""],
      ["nagad", "Nagad", "", "Send Money"],
    ]) {
      f.append("method_id", id!);
      f.append("method_name", name!);
      f.append("method_account", account!);
      f.append("method_kind", kind!);
    }
    const rows = methodRowsFromForm(f);
    expect(rows).toHaveLength(2);
    expect(paymentSchema.safeParse({ methods: rows, instructions: "" }).success).toBe(true);
    expect(paymentSchema.safeParse({ methods: [rows[0], rows[0]], instructions: "" }).success).toBe(false);
    expect(paymentSchema.safeParse({ methods: [{ ...rows[0]!, id: "B Kash" }], instructions: "" }).success).toBe(false);
  });
  it("keeps the notice to one line and grant days in range", () => {
    expect(noticeSchema.safeParse({ text: "a\nb" }).success).toBe(false);
    const uid = "88c4ceb9-a894-47ea-b299-c25516e2c9f0";
    const g = (o: object) => grantPremiumSchema.safeParse({ user_id: uid, label: "", note: "", ...o });
    expect(g({ duration: "30" }).data?.days).toBe(30);
    expect(g({ duration: "lifetime" }).data?.days).toBeNull();
    expect(g({ duration: "lifetime" }).success).toBe(true);
    expect(g({ duration: "custom", custom_days: "45" }).data?.days).toBe(45);
    expect(g({ duration: "custom", custom_days: "0" }).success).toBe(false);
    expect(g({ duration: "custom", custom_days: "3661" }).success).toBe(false);
    expect(g({ duration: "forever" }).success).toBe(false);
  });
  it("parses invite email lists", () => {
    expect(parseEmails(" A@x.com, b@y.org;\nA@x.com  c@z.edu ")).toEqual(["a@x.com", "b@y.org", "c@z.edu"]);
    const i = (o: object) => invitePremiumSchema.safeParse({ duration: "14", label: "trial", note: "", ...o });
    expect(i({ emails: "a@x.com\nb@y.org" }).data?.emails).toHaveLength(2);
    expect(i({ emails: "  " }).success).toBe(false);
  });
});

describe("helpers", () => {
  it("maps database errors to plain words", () => {
    expect(friendlyDbError({ code: "P0001", message: "you already have a request waiting for review" })).toBe(
      "you already have a request waiting for review.",
    );
    expect(friendlyDbError({ code: "42501", message: "admins only" })).toBe(ADMIN_ONLY);
    expect(friendlyDbError({ code: "42501", message: 'new row violates row-level security policy for table "app_settings"' })).toBe(ADMIN_ONLY);
    expect(friendlyDbError({ code: "XX000", message: "internal secret detail" }, "fallback")).toBe("fallback");
  });
  it("formats sizes and days", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(17381043)).toBe("16.6 MB");
    expect(formatBytes(1024 ** 3)).toBe("1 GB");
    expect(daysUntil(new Date(Date.now() + 2.5 * 86_400_000))).toBe(3);
    expect(daysUntil("2000-01-01")).toBe(0);
  });
});

import { bulkReviewSchema, restoreQuestionSchema } from "../schemas";

describe("review undo and accept all", () => {
  it("accept all needs the number it was shown, and over 100 the typed number", () => {
    expect(bulkReviewSchema.safeParse({ action: "approve", expected: "40" }).success).toBe(true);
    expect(bulkReviewSchema.safeParse({ action: "approve", expected: "0" }).success).toBe(false);
    expect(bulkReviewSchema.safeParse({ action: "approve" }).success).toBe(false);
    expect(bulkReviewSchema.safeParse({ action: "approve", expected: "2240" }).success).toBe(false);
    expect(bulkReviewSchema.safeParse({ action: "approve", expected: "2240", typed: "2,239" }).success).toBe(false);
    expect(bulkReviewSchema.safeParse({ action: "approve", expected: "2240", typed: "2,240" }).success).toBe(true);
  });
  it("restore takes one question id", () => {
    expect(restoreQuestionSchema.safeParse({ question_id: "010ef8de-c4ce-4cd4-bbc9-49a0c7a3e162" }).success).toBe(true);
    expect(restoreQuestionSchema.safeParse({ question_id: "nope" }).success).toBe(false);
  });
});
