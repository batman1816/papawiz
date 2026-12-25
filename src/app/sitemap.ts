import type { MetadataRoute } from "next";
import { getCatalog } from "@/lib/public-data";
import { SITE } from "@/lib/site";

export const revalidate = 3600;

/** Public pages only: nothing that just redirects to sign-in. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const codes = new Set<string>();
  for (const board of await getCatalog()) {
    for (const q of board.qualifications) for (const s of q.syllabuses) if (s.questions > 0) codes.add(s.code);
  }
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
