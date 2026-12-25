"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const ITEMS = [
  { href: "/admin", label: "overview", emoji: "📊", color: "bg-c1", adminOnly: false },
  { href: "/admin/requests", label: "requests", emoji: "💸", color: "bg-c6", adminOnly: true },
  { href: "/admin/users", label: "users", emoji: "👥", color: "bg-c5", adminOnly: true },
  { href: "/admin/free-premium", label: "free premium", emoji: "🎁", color: "bg-c2", adminOnly: true },
  { href: "/admin/messages", label: "messages", emoji: "💌", color: "bg-c2", adminOnly: false },
  { href: "/admin/papers", label: "past papers", emoji: "📚", color: "bg-c1", adminOnly: false },
  { href: "/admin/review", label: "review", emoji: "🧐", color: "bg-c3", adminOnly: false },
  { href: "/admin/reports", label: "reports", emoji: "⚑", color: "bg-c1", adminOnly: false },
  { href: "/admin/settings", label: "settings", emoji: "⚙️", color: "bg-c4", adminOnly: true },
  { href: "/admin/ai", label: "AI", emoji: "🤖", color: "bg-c4", adminOnly: true },
] as const;

/** Side nav on desktop, a scrollable pill row on phones. People only see the pages they can use. */
export function AdminNav({ isAdmin, roles }: { isAdmin: boolean; roles: string[] }) {
  const pathname = usePathname();
  const row = useRef<HTMLUListElement>(null);
  // on a phone the row scrolls sideways: bring the page you're on into view
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (row.current && on) row.current.scrollLeft = on.offsetLeft - (row.current.clientWidth - on.clientWidth) / 2;
  }, [pathname]);
  return (
    <nav aria-label="Admin" className="lg:sticky lg:top-24">
      <p className="label hidden text-white/45 lg:block">admin</p>
      <ul ref={row} className="relative -mx-4 flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] lg:mx-0 lg:mt-4 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0 lg:pb-0">
        {ITEMS.filter((item) => isAdmin || !item.adminOnly).map((item) => {
          const active = item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-full border px-4 py-2.5 text-sm font-semibold transition-colors lg:rounded-2xl",
                  active ? "border-white bg-white text-black" : "border-white/10 bg-white/[0.03] text-white/75 hover:bg-white/[0.07] hover:text-white",
                )}
              >
                <span className={cn("size-2 rounded-full", item.color)} aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-6 hidden rounded-2xl border border-white/10 p-4 lg:block">
        <p className="label text-white/45">you are</p>
        <p className="mt-1.5 text-sm text-white/80">{roles.map((r) => r.replace("_", " ")).join(" + ") || "staff"}</p>
        <Link href="/account" className="mt-1 inline-block py-2.5 text-sm text-c6 underline-offset-4 hover:underline">
          ← back to account
        </Link>
      </div>
    </nav>
  );
}
