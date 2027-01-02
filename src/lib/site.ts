export const SITE = {
  name: "PapaWiz",
  url: "https://papawiz.vercel.app",
  tagline: "Exam papers from real past-paper questions",
  description:
    "Find Cambridge and Pearson Edexcel past papers, or make your own exam paper from real past-paper questions by topic, marks and difficulty. Free.",
} as const;

/** Where people land after signing in when they didn't come from a page. */
export const HOME_AFTER_LOGIN = "/generate";

/** Only same-site relative paths are allowed as a post-login destination. Never the sign-in pages themselves. */
export function safeNext(value: unknown, fallback = HOME_AFTER_LOGIN): string {
  if (typeof value !== "string") return fallback;
  const v = value.trim();
  // Browsers drop tabs and newlines and read "\\" as "/", so "/\t/evil.com" would leave the site.
  if (!v.startsWith("/") || v.length > 2000 || /[\u0000-\u001f\u007f\\]/.test(v)) return fallback;
  let url: URL;
  try {
    url = new URL(v, "http://site.invalid");
  } catch {
    return fallback; // "//" and the like are no address at all
  }
  if (url.host !== "site.invalid" || url.pathname.startsWith("//")) return fallback;
  if (/^\/(login|signup)\/?$/.test(url.pathname)) return fallback;
  return v;
}
