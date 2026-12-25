import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Same width and side padding as the site header, so every left edge on the home page lines up. */
export const WRAP = "mx-auto w-full max-w-[1600px] px-4 md:px-6";

export function Section({ id, title, intro, children, className }: { id: string; title: ReactNode; intro?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn(WRAP, "scroll-mt-20 py-10", className)}>
      <div className="flex flex-col gap-x-10 gap-y-3 md:flex-row md:items-end md:justify-between">
        <h2 id={`${id}-title`} className="mega pb-[0.08em] text-[clamp(2.75rem,5.4vw,5rem)] leading-[0.88] text-white">
          {title}
        </h2>
        {intro ? <div className="w-full max-w-md text-[17px] leading-snug text-white/75 md:pb-1">{intro}</div> : null}
      </div>
      <div className="mt-6">{children}</div>
    </section>
  );
}
