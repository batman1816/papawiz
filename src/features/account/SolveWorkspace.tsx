"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { SolutionsPanel } from "@/features/papers/SolutionsPanel";

/** The chosen paper: the worked-solutions panel plus links to the printable copies. Remounted per paper (key). */
export function SolveWorkspace({ paperId, title }: { paperId: string; title: string }) {
  // null until the saved solutions have been counted, so nothing on the page changes its mind
  const [have, setHave] = useState<number | null>(null);
  const [fresh, setFresh] = useState(false);
  const pdf = (copy: "teacher" | "markscheme") => `/papers/${paperId}/pdf?copy=${copy}`;
  return (
    <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
      <h2 className="break-words font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">{title}</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        <a href={pdf("teacher")} target="_blank" rel="noopener noreferrer" className={buttonClass(have ? "primary" : "secondary")}>
          {have ? "open teacher copy with solutions ↗" : "open teacher copy ↗"}
        </a>
        <a href={pdf("markscheme")} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
          open mark scheme ↗
        </a>
      </div>
      {have === 0 ? <p className="mt-2 text-[13px] text-white/50">it has the mark scheme only. add worked solutions below.</p> : null}
      {fresh ? (
        <p role="status" className="mt-2 text-[13px] text-c2">
          new solutions saved. open the teacher copy again to see them.
        </p>
      ) : null}
      <div className="mt-5">
        <SolutionsPanel
          paperId={paperId}
          questionKey={paperId}
          onChange={(n, generated) => {
            setHave(n);
            if (generated) setFresh(true);
          }}
        />
      </div>
    </div>
  );
}
