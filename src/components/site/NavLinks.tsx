"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { MAIN_NAV, currentState } from "./nav";

/** The four main links, with the current one marked. `bar` is the laptop header, `list` the phone menu. */
export function NavLinks({ variant }: { variant: "bar" | "list" }) {
  const path = usePathname();
  return MAIN_NAV.map((item) => {
    const current = currentState(path, item);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={current}
        className={cn(
          "relative flex items-center font-semibold transition-colors hover:text-white",
          variant === "bar" ? "h-11 px-3 text-[15px] lg:px-4" : "min-h-12 rounded-xl px-4 text-[17px] hover:bg-white/5",
          current ? "text-white" : "text-white/70",
          current && variant === "list" && "bg-white/[0.08]",
        )}
      >
        {item.label}
        {current ? (
          <span
            aria-hidden="true"
            className={variant === "bar" ? "absolute inset-x-3 bottom-1 h-[3px] rounded-full bg-c6 lg:inset-x-4" : "ml-auto h-5 w-[3px] rounded-full bg-c6"}
          />
        ) : null}
      </Link>
    );
  });
}
