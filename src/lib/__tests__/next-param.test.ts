import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/site";

describe("safeNext", () => {
  it("keeps a page on this site, with its query and hash", () => {
    for (const p of ["/", "/past-papers/0580", "/generate?syllabus=abc&kind=worksheet", "/ai#help", "/papers/1?x=%2F%2Fa"]) {
      expect(safeNext(p)).toBe(p);
    }
  });

  it("never leaves the site", () => {
    const bad = [
      "https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r\n//evil.com", "/.//evil.com",
      "/..//evil.com", "//", "///", "//#", "//@", "\u3000//", "javascript:alert(1)", "evil.com", " https://evil.com", "", `/${"a".repeat(3000)}`,
    ];
    for (const p of bad) expect(safeNext(p), JSON.stringify(p)).toBe("/generate");
  });

  it("does not send people back to the sign-in pages", () => {
    expect(safeNext("/login?next=/login")).toBe("/generate");
    expect(safeNext("/signup")).toBe("/generate");
  });

  it("uses the fallback for a missing value", () => {
    expect(safeNext(null)).toBe("/generate");
    expect(safeNext(undefined, "/reset-password")).toBe("/reset-password");
  });
});
