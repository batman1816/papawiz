import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: "https://papawiz.vercel.app/sitemap.xml",
    host: "https://papawiz.vercel.app",
  };
}
