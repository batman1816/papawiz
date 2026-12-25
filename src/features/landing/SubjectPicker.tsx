"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Section } from "./Section";
import type { SubjectLevel } from "./subjects";

/** One level at a time, laid out like a contents page: name, dots, code. Every link is in the HTML for search engines.
    A subject opens its past papers, or the paper maker while it has no original PDFs yet. */
export function SubjectPicker({ levels, withPapers }: { levels: SubjectLevel[]; withPapers: string[] }) {
  const [open, setOpen] = useState(levels[0]?.key);
  return (
    <Section
      id="subjects"
      title="pick your subject"
      intro={
        <div role="group" aria-label="Level" className="flex w-full rounded-full bg-white/[0.08] p-1">
          {levels.map((l) => (
            <button
              key={l.key}
              type="button"
              aria-pressed={open === l.key}
              onClick={() => setOpen(l.key)}
              className={cn("h-11 flex-1 rounded-full text-[15px] font-bold transition-colors", open === l.key ? "bg-white text-black" : "text-white/80 hover:text-white")}
            >
              {l.label}
            </button>
          ))}
        </div>
      }
    >
      {levels.map((l) => (
        <div key={l.key} hidden={open !== l.key} className={cn("bg-black gap-x-12 gap-y-7 md:grid-cols-2", open === l.key && "grid")}>
          {l.lists.map((list) => (
            <div key={list.key} className={l.lists.length === 1 ? "md:col-span-2" : undefined}>
              <h3 className="border-b border-white/30 pb-2 text-xl">
                {list.board} <span className="font-semibold text-white/65">{list.name}</span>
              </h3>
              <ul className={cn(l.lists.length === 1 && "gap-x-12 md:columns-2")}>
                {list.rows.map((r) => (
                  <li key={r.code} className="break-inside-avoid">
                    <Link prefetch={false} href={withPapers.includes(r.id) ? `/past-papers/${r.code}` : `/generate?syllabus=${r.id}`} className="group flex min-h-11 items-center gap-3 text-[17px] md:min-h-10 font-semibold text-white/90 hover:text-c1">
                      {r.name}
                      <span aria-hidden="true" className="leader" />
                      <span className="text-[15px] font-medium tabular-nums text-white/65 group-hover:text-c1">{r.code}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </Section>
  );
}
