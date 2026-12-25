import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const TONES = {
  c1: "text-c1 border-c1/60",
  c2: "text-c2 border-c2/60",
  c3: "text-c3 border-c3/60",
  c4: "text-c4 border-c4/60",
  c5: "text-c5 border-c5/60",
  c6: "text-c6 border-c6/60",
} as const;

/**
 * Page header in the home page's voice: mono label pill, huge lowercase silver title, one sticker.
 * `tone` is the chapter colour (c1..c6) of the label.
 */
export function MegaHeader({
  label,
  title,
  sticker,
  tone = "c6",
  size = "lg",
  align = "left",
  children,
  className,
}: {
  label: ReactNode;
  title: ReactNode;
  sticker?: string;
  tone?: keyof typeof TONES;
  size?: "md" | "lg";
  align?: "left" | "center";
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("relative flex flex-col", align === "center" ? "items-center text-center" : "items-start", className)}>
      <p className={cn("label inline-flex rounded-full border px-3 py-1", TONES[tone])}>{label}</p>
      {/* w-fit so the silver fade and the sticker hug the words, not the whole row */}
      <div className="relative mt-5 w-fit max-w-full">
        <h1
          className={cn(
            "mega chrome pb-[0.12em] pr-[0.05em]",
            size === "lg" ? "text-[clamp(3.6rem,13vw,9.5rem)]" : "text-[clamp(3rem,10vw,6.5rem)]",
          )}
        >
          {title}
        </h1>
        {sticker ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/stickers/${sticker}.png`}
            alt=""
            aria-hidden="true"
            width={96}
            height={96}
            className={cn(
              "sticker pointer-events-none absolute rotate-12",
              size === "lg" ? "-right-3 -top-14 max-[359px]:right-0 w-14 sm:-right-20 sm:-top-4 sm:w-24" : "-right-3 -top-12 w-12 sm:-right-16 sm:-top-3 sm:w-20",
            )}
          />
        ) : null}
      </div>
      {children ? <div className="mt-4 max-w-2xl text-lg leading-snug text-white/75 md:text-xl">{children}</div> : null}
    </header>
  );
}
