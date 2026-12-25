/** The site menu. The header and the footer both read it, so the names always match. */
export const MAIN_NAV = [
  { href: "/past-papers", label: "past papers", also: [] },
  { href: "/generate", label: "make a paper", also: [] },
  { href: "/ai", label: "AI help", also: ["/solve", "/ai-questions", "/check"] },
  { href: "/pricing", label: "pricing", also: ["/upgrade"] },
] as const satisfies readonly { href: string; label: string; also: readonly string[] }[];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** What aria-current should say for a menu item: this very page, a page inside its section, or neither. */
export function currentState(path: string, item: (typeof MAIN_NAV)[number]): "page" | "true" | undefined {
  if (path === item.href) return "page";
  return [item.href, ...item.also].some((base) => under(path, base)) ? "true" : undefined;
}
