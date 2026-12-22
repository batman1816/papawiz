"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A bar at the top from the moment a link is pressed until the new page is there, so a press never feels ignored.
 * A link to the page you are already on goes back to the top instead of doing nothing.
 */
export function NavProgress() {
  const here = `${usePathname()}?${useSearchParams()}`;
  const [from, setFrom] = useState<string | null>(null);
  const busy = from !== null && from === here;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a") : null;
      if (!a || !a.href || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || /\/pdf$/.test(to.pathname)) return;
      if (to.pathname === location.pathname && to.search === location.search) {
        if (!to.hash) window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setFrom(`${location.pathname}?${new URLSearchParams(location.search)}`);
    };
    // capture: before the menu closes or the router takes over
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // a page that never arrives must not leave the bar running
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setFrom(null), 15_000);
    return () => clearTimeout(t);
  }, [busy]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[70]">
      {busy ? (
        <>
          <span className="sr-only">loading…</span>
          <span className="nav-progress block h-[3px] origin-left bg-c6" aria-hidden="true" />
        </>
      ) : null}
    </div>
  );
}
