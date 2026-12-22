"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { SolutionsPanel } from "@/features/papers/SolutionsPanel";

/** The chosen paper: the worked-solutions panel plus links to the printable copies. Remounted per paper (key). */
export function SolveWorkspace({ paperId, title }: { paperId: string; title: string }) {
  const [have, setHave] = useState(0);
  const [fresh, setFresh] = useState(false);
  const pdf = (copy: "teacher" | "markscheme") => `/papers/${paperId}/pdf?copy=${copy}`;
  return (
    <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
      <p className="label text-c4">chosen paper</p>
      <h2 className="mt-1 break-words font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">{title}</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        <a href={pdf("teacher")} target="_blank" rel="noopener noreferrer" className={buttonClass(have > 0 ? "primary" : "secondary", "sm")}>
          open solved teacher copy ↗
        </a>
        <a href={pdf("markscheme")} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>
          open mark scheme ↗
        </a>
      </div>
      {have === 0 ? <p className="mt-2 text-[13px] text-white/50">the teacher copy has the mark scheme now. worked solutions appear in it once you generate them below.</p> : null}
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
