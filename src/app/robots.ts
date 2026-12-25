import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // "/papers" does not match "/past-papers", nor "/ai-questions" the public "/ai".
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/account", "/papers", "/generate", "/upgrade", "/check", "/solve", "/ai-questions", "/reset-password", "/auth"] }],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
