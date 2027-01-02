import type { NextConfig } from "next";

/*
 * Security headers. The full Content-Security-Policy for pages needs a fresh nonce per request, so it is set in
 * src/proxy.ts. The short one here covers whatever the proxy skips (static files).
 */
const everywhere = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
];

/** Our own PDFs are previewed in a frame on our own pages. */
const ownFrame = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
];

/** Signed-in pages: never in search results. */
const PRIVATE = ["account", "admin", "papers", "generate", "upgrade", "check", "solve", "ai-questions", "reset-password", "auth"];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: everywhere },
      // a later rule wins for the same header
      { source: "/papers/:id/pdf", headers: ownFrame },
      { source: "/account/branding/preview", headers: ownFrame },
      { source: "/pic/:path*", headers: ownFrame },
      ...PRIVATE.map((p) => ({ source: `/${p}/:path*`, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] })),
      // the folder name carries the pdfjs-dist version (scripts/copy-pdfjs.mjs), so a new version is a new address
      { source: "/pdfjs/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/stickers/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
};

export default nextConfig;
