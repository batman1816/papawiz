import Link from "next/link";
import { cn } from "@/lib/cn";

export function Wordmark({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link
      href={href}
      className={cn("shrink-0 font-display text-xl font-extrabold tracking-[-0.06em] text-white md:text-2xl", className)}
      aria-label="papawiz home"
    >
      papawiz<span className="text-c6">.</span>
    </Link>
  );
}
