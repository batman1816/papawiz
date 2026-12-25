"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { RemakePanel } from "./RemakePanel";

export type PickSource = { id: string; label: string; marks: number; preview: string };

const btn = "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-40";

/** The past-paper questions to choose from. Picking one opens the remake form right under it. */
export function SourcePicker({ items }: { items: PickSource[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="space-y-3">
      {items.map((s) => {
        const on = open === s.id;
        return (
          <li key={s.id} className={cn("rounded-2xl border p-4", on ? "border-[var(--color-c4)]/60 bg-[var(--color-c4)]/[0.05]" : "border-white/10 bg-[#0d0d0d]")}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold">[{s.marks} mark{s.marks === 1 ? "" : "s"}]</span>
                  <span className="font-mono text-xs text-white/50">{s.label}</span>
                </p>
                <p className="mt-2 text-[15px] leading-relaxed text-white/80">{s.preview || "(no text preview)"}</p>
              </div>
              <button
                type="button"
                aria-expanded={on}
                aria-controls={`pick-${s.id}`}
                onClick={() => setOpen(on ? null : s.id)}
                className={cn(btn, "h-10 px-4 text-sm", on ? "bg-white/10 text-white" : "bg-[var(--color-c4)] text-black hover:brightness-110")}
              >
                {on ? "close" : (<>make new ones like this <span aria-hidden="true">✨</span></>)}
              </button>
            </div>
            {on ? (
              <div id={`pick-${s.id}`} className="mt-4">
                <RemakePanel
                  idPrefix={`pick-${s.id}`}
                  source={{ id: s.id, label: s.label }}
                  defaultMarks={s.marks}
                  onClose={() => setOpen(null)}
                  actions={() => (
                    <Link href="/ai-questions" className={cn(btn, "h-10 border border-white/20 px-4 text-sm hover:bg-white/10")}>
                      open my AI questions
                    </Link>
                  )}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
