import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "@/lib/csp";

describe("contentSecurityPolicy", () => {
  it("allows scripts only with the nonce, and no eval outside development", () => {
    const csp = contentSecurityPolicy("abc");
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic';");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(contentSecurityPolicy("abc", true)).toContain("'unsafe-eval'");
  });

  it("lets Drive previews and Supabase files through", () => {
    const frames = contentSecurityPolicy("n").split("; ").find((d) => d.startsWith("frame-src"))!;
    expect(frames).toContain("https://drive.google.com");
    expect(frames).toContain("https://brliiodjtrvjqpzlstxd.supabase.co");
  });
});
