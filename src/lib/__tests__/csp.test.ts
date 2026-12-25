import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "@/lib/csp";
import nextConfig from "../../../next.config";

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

describe("headers on static files", () => {
  // A bundled worker (PDF.js) runs under the headers of its own file, not the page's nonce policy. A script-src or
  // default-src added here would stop its wasm decoders for scanned pages (JBIG2, JPEG 2000, ICC colour).
  it("leave scripts in workers unrestricted", async () => {
    const rules = await nextConfig.headers!();
    const policies = rules.filter((r) => r.source === "/:path*").flatMap((r) => r.headers.filter((h) => h.key === "Content-Security-Policy"));
    expect(policies).toHaveLength(1);
    expect(policies[0]!.value).not.toMatch(/(script|default|worker)-src/);
  });
});
