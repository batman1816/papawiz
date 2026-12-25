import type { MetadataRoute } from "next";
import { getSubjects } from "@/features/library/data";
import { SITE } from "@/lib/site";

export const revalidate = 3600;

/** Public pages only: nothing that just redirects to sign-in. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const codes = new Set((await getSubjects())?.map((s) => s.code));
  const page = (path: string, priority: number, changeFrequency: "weekly" | "monthly") => ({ url: `${SITE.url}${path}`, priority, changeFrequency });
  return [
    page("", 1, "weekly"),
    page("/past-papers", 0.9, "weekly"),
    ...[...codes].sort().map((c) => page(`/past-papers/${encodeURIComponent(c)}`, 0.8, "weekly")),
    page("/ai", 0.6, "monthly"),
    page("/pricing", 0.6, "monthly"),
    ...["/signup", "/contact", "/terms", "/privacy", "/refunds", "/copyright"].map((p) => page(p, 0.3, "monthly")),
  ];
}
