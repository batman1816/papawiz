import Link from "next/link";
import { cn } from "@/lib/cn";

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="6" fill="#1e3a5f" />
      <path d="M9 7.5h9.2c3.9 0 6.3 2.1 6.3 5.6s-2.4 5.7-6.3 5.7H13v5.7H9V7.5Zm4 3.3v4.7h4.8c1.6 0 2.6-.9 2.6-2.4s-1-2.3-2.6-2.3H13Z" fill="#faf9f6" />
      <path d="M9 26.5h14" stroke="#faf9f6" strokeWidth="1.4" strokeLinecap="round" opacity=".55" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn("flex items-center gap-2.5 rounded-sm", className)} aria-label="PapaWiz home">
      <Mark />
      <span className="font-serif text-[21px] font-semibold tracking-[-0.01em] text-ink">PapaWiz</span>
    </Link>
  );
}
