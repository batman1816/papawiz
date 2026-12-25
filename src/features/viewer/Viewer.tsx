"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { Bar } from "./Bar";
import { Divider } from "./Divider";
import type { ViewerPaper } from "./paper";
import { PdfPane, type PdfPaneHandle } from "./pdf/PdfPane";
import { printPdf } from "./print";
import { keepSchemePage, schemePage, useSplit } from "./remembered";
import { splitBasis } from "./split";
import { useFullscreen } from "./useFullscreen";
import { useShortcuts } from "./useShortcuts";

type Message = { text: string; bad?: boolean };

/**
 * The paper is the page: one bar, and the PDF in all the space that is left. The mark scheme opens beside it; under
 * 768px there is room for one, so opening it swaps them. Both stay mounted and hidden, which keeps their place and zoom.
 */
export function Viewer({ paper }: { paper: ViewerPaper }) {
  const { doc, scheme } = paper;
  const root = useRef<HTMLDivElement>(null);
  const paperPane = useRef<PdfPaneHandle>(null);
  const schemePane = useRef<PdfPaneHandle>(null);
  const full = useFullscreen(root);
  const split = useSplit();
  const [open, setOpen] = useState(paper.startOnScheme);
  const [startPage] = useState(() => (scheme ? schemePage(scheme.id) : 1));
  const [message, setMessage] = useState<Message | null>(null);

  function showScheme(to: boolean) {
    if (!scheme) return setMessage({ text: "no mark scheme for this paper yet" });
    const focused = document.activeElement;
    flushSync(() => setOpen(to));
    // the pane someone was scrolling with the keyboard is gone: carry on in the other one
    if (focused && focused !== document.body && !focused.getClientRects().length) (to ? schemePane : paperPane).current?.focus();
  }

  useShortcuts({ f: full.toggle, m: doc.kind === "mark_scheme" ? undefined : () => showScheme(!open) });

  async function print(src: string) {
    setMessage(null);
    await printPdf(src).catch(() => setMessage({ text: "couldn't print it just now. download the PDF and print that.", bad: true }));
  }

  return (
    <div ref={root} className={cn("flex min-h-0 flex-1 flex-col bg-black", full.on && "fixed inset-0 z-50")}>
      <Bar paper={paper} schemeOpen={open} onScheme={showScheme} fullscreen={full.on} onFullscreen={full.toggle} onPrint={print} />
      {message ? (
        <p role={message.bad ? "alert" : "status"} className={cn("flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-surface-2 px-4 py-1.5 text-sm", message.bad ? "text-danger" : "text-white")}>
          {message.text}
          <button type="button" onClick={() => setMessage(null)} className="h-11 px-2 font-semibold text-white">close</button>
        </p>
      ) : null}
      <div className="@container/panes flex min-h-0 flex-1">
        <div id="paper-pane" className={cn("relative min-w-0", open && "@max-[768px]/panes:hidden")} style={{ flex: open ? `0 0 ${splitBasis(split)}` : "1 1 0%" }}>
          <PdfPane ref={paperPane} src={doc.src} label={doc.label} />
        </div>
        {scheme ? (
          <>
            <Divider split={split} controls="paper-pane" className={open ? "@max-[768px]/panes:hidden" : "hidden"} />
            <div id="scheme-pane" className={cn("relative min-w-0 flex-1 duration-150 motion-safe:transition-opacity motion-safe:starting:opacity-0", !open && "hidden")}>
              <PdfPane ref={schemePane} src={scheme.src} label={scheme.label} initialPage={startPage} onPage={(page) => keepSchemePage(scheme.id, page)} />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
