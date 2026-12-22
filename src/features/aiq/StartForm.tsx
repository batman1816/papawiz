"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

/** The syllabus + topic form. Picking one loads the next part straight away; without JS the button still does it. */
export function StartForm({ children, button }: { children: ReactNode; button: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const go = (form: HTMLFormElement, changed?: string) => {
    const data = new FormData(form);
    const q = new URLSearchParams();
    const syllabus = String(data.get("syllabus") ?? "");
    const topic = String(data.get("topic") ?? "");
    if (!syllabus) return;
    q.set("syllabus", syllabus);
    // topics belong to a syllabus, so a new syllabus starts from "all topics"
    if (topic && changed !== "syllabus") q.set("topic", topic);
    start(() => router.push(`/ai-questions/new?${q}`, { scroll: false }));
  };
  return (
    <form
      method="get"
      action="/ai-questions/new"
      aria-busy={busy || undefined}
      onChange={(e) => {
        if (e.target instanceof HTMLSelectElement) go(e.currentTarget, e.target.name);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        go(e.currentTarget);
      }}
      className="grid gap-4 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:grid-cols-[1fr_1fr_auto] md:items-end md:p-6"
    >
      {children}
      <button type="submit" disabled={busy} className="h-12 rounded-full bg-[var(--color-c4)] px-6 font-semibold text-black hover:brightness-110 disabled:opacity-60">
        {busy ? "loading…" : button}
      </button>
    </form>
  );
}
