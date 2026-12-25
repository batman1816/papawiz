import type { NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { updateSession } from "@/lib/supabase/proxy";

/** Routes that return our own PDFs: next.config.ts lets our pages frame them, and nothing else applies. */
const OWN_PDF = /^\/(papers\/[^/]+\/pdf|account\/branding\/preview)$/;

export async function proxy(request: NextRequest) {
  if (OWN_PDF.test(request.nextUrl.pathname)) return await updateSession(request);

  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development");
  // Next reads the nonce from the request's policy and puts it on its own scripts.
  request.headers.set("content-security-policy", csp);
  const response = await updateSession(request);
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Everything except static files, images and the generated icons.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon|opengraph-image|twitter-image|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
