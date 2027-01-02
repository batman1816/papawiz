import type { NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { updateSession } from "@/lib/supabase/proxy";

/** Routes that return PDFs: the page policy is not put on them, only the headers from next.config.ts. */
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
    // Everything except static files, images, the generated icons, the past paper PDFs and the question pictures: those
    // are cached on the CDN, and the session cookie must not be refreshed onto them (the PDF route reads the session
    // itself when it needs it).
    "/((?!past-papers/file/[^/]+/pdf$|pic/|_next/static|_next/image|pdfjs/|favicon.ico|icon.svg|apple-icon|opengraph-image|twitter-image|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
