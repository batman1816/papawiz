import { SiteHeader } from "@/components/site/SiteHeader";

/** Exactly one screen: a slim header, then the paper. No footer and no grid lines, and only the paper scrolls. */
export default function ViewerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-black">
      <SiteHeader slim />
      <main id="main" className="flex min-h-0 flex-1 flex-col">
        {children}
      </main>
    </div>
  );
}
