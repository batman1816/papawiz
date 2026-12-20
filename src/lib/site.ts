export const SITE = {
  name: "PapaWiz",
  url: "https://papawiz.vercel.app",
  tagline: "Exam papers from real past-paper questions",
  description:
    "Build print-ready exam papers from real Cambridge and Pearson Edexcel past-paper questions. Choose the syllabus, topics, marks and difficulty. Free, with no daily limits.",
} as const;

/** Only same-site relative paths are allowed as a post-login destination. */
export function safeNext(value: unknown, fallback = "/generate"): string {
  if (typeof value !== "string") return fallback;
  const v = value.trim();
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || v.includes("\n")) return fallback;
  return v;
}
