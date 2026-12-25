"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Bar } from "./Bar";
import type { ViewerPaper } from "./paper";
import { PdfPane } from "./pdf/PdfPane";
import { printPdf } from "./print";
import { useFullscreen } from "./useFullscreen";
import { useShortcuts } from "./useShortcuts";

/** The paper is the page: one bar, and the PDF in all the space that is left. */
export function Viewer({ paper }: { paper: ViewerPaper }) {
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const full = useFullscreen(root);
  const [message, setMessage] = useState("");
  const other = paper.doc.kind === "mark_scheme" ? paper.questionPaperId : paper.markSchemeId;

  useShortcuts({ f: full.toggle, m: other ? () => router.push(`/past-papers/file/${other}`) : undefined });

  async function print() {
    setMessage("");
    await printPdf(paper.doc.src).catch(() => setMessage("couldn't print it just now. download the PDF and print that."));
  }

  return (
    <div ref={root} className={cn("flex min-h-0 flex-1 flex-col bg-black", full.on && "fixed inset-0 z-50")}>
      <Bar paper={paper} fullscreen={full.on} onFullscreen={full.toggle} onPrint={print} />
      {message ? (
        <p role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-surface-2 px-4 py-1.5 text-sm text-danger">
          {message}
          <button type="button" onClick={() => setMessage("")} className="h-9 px-2 font-semibold text-white">close</button>
        </p>
      ) : null}
      <PdfPane src={paper.doc.src} label={paper.doc.label} className="min-h-0 flex-1" />
    </div>
  );
}
