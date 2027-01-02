import { SUPABASE_URL } from "@/lib/supabase/config";

const DRIVE = "https://drive.google.com https://*.googleusercontent.com";

/**
 * The policy for our pages. Scripts need this request's nonce, which is why every page is rendered per request
 * (see the root layout). Styles stay 'unsafe-inline': React and GSAP write style attributes.
 */
export function contentSecurityPolicy(nonce: string, dev = false): string {
  const supabase = new URL(SUPABASE_URL).origin;
  const live = supabase.replace(/^http/, "ws");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabase} ${DRIVE}`,
    "font-src 'self' data:",
    `connect-src 'self' data: blob: ${supabase} ${live}`,
    `frame-src 'self' blob: ${supabase} ${DRIVE}`,
    `media-src 'self' blob: ${supabase}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    // question pictures are small PDFs from our own /pic/ addresses, shown in an <object>
    "object-src 'self'",
    "base-uri 'self'",
    // a Google sign-in posted before the page's scripts load is redirected on to these
    `form-action 'self' ${supabase} https://accounts.google.com`,
    "frame-ancestors 'none'",
  ].join("; ");
}
