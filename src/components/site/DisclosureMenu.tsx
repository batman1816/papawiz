"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A native <details> menu that also closes on an outside click, Escape (focus goes back to the button),
 * choosing a link (or anything marked data-close) and any navigation. No JS needed to open it.
 * On a phone the panel hangs from the header, so it stays on screen wherever its button sits.
 */
export function DisclosureMenu({
  summary,
  summaryClassName,
  label,
  panelClassName,
  children,
  className,
}: {
  summary: ReactNode;
  summaryClassName?: string;
  /** accessible name of the button */
  label: string;
  panelClassName?: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (ref.current?.open) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onPointer = (e: PointerEvent) => {
      if (el.open && e.target instanceof Node && !el.contains(e.target)) el.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && el.open) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <details ref={ref} className={cn("group md:relative", className)}>
      <summary aria-label={label} className={cn("cursor-pointer list-none [&::-webkit-details-marker]:hidden", summaryClassName)}>
        {summary}
      </summary>
      <div
        className={cn("absolute right-4 top-[calc(100%+8px)] z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain md:right-0 rounded-2xl border border-white/10 bg-surface-2 p-2 shadow-paper", panelClassName)}
        onClick={(e) => {
          if (e.target instanceof Element && e.target.closest("a, [data-close]")) ref.current?.removeAttribute("open");
        }}
      >
        {children}
      </div>
    </details>
  );
}
