"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { saveProgressAction, type Saved } from "./actions";
import { Bar } from "./Bar";
import { Dialog } from "./Dialog";
import { Divider } from "./Divider";
import { download, drawnPdf } from "./ink/export";
import { InkPage } from "./ink/InkPage";
import type { PageId, Side } from "./ink/store";
import { FingerHint, Toolbar } from "./ink/Toolbar";
import { useInk } from "./ink/useInk";
import type { Mock } from "./mock";
import { checkMockAction, finishMockAction, startMockAction, type MockAnswer } from "./mock-actions";
import { MockResult } from "./MockResult";
import { MockRun } from "./MockRun";
import { MockSetup, type Facts } from "./MockSetup";
import { sideOf, type Me, type ViewerPaper } from "./paper";
import { PdfPane, type PdfPaneHandle } from "./pdf/PdfPane";
import { printPdf } from "./print";
import { keepSchemePage, schemePage, useSplit } from "./remembered";
import { splitBasis } from "./split";
import { ToolButton } from "./ToolButton";
import { useFullscreen } from "./useFullscreen";
import { useMockTabs } from "./useMockTabs";
import { useShortcuts } from "./useShortcuts";

type Message = { text: string; bad?: boolean; signIn?: boolean; /** A button that brings back the end of the mock. */ result?: boolean };

/**
 * The paper is the page: one bar, and the PDF in all the space that is left. The mark scheme opens beside it; under
 * 768px there is room for one, so opening it swaps them. Both stay mounted and hidden, which keeps their place and zoom.
 */
export function Viewer({ paper, startPage }: { paper: ViewerPaper; /** From the address, for the PDF it names. */ startPage?: number }) {
  const { doc, scheme } = paper;
  const root = useRef<HTMLDivElement>(null);
  const paperPane = useRef<PdfPaneHandle>(null);
  const schemePane = useRef<PdfPaneHandle>(null);
  const full = useFullscreen(root);
  const split = useSplit();
  const exam = paper.key !== null && doc.kind === "question_paper";
  const here = paper.mock?.key === paper.key;
  /** The mock that runs on this paper: only the paper and the time are left on screen. */
  const [running, setRunning] = useState<Mock | null>(exam && here ? paper.mock : null);
  const [elsewhere, setElsewhere] = useState<Mock | null>(paper.mock && !here && paper.mock.end > paper.mock.now ? paper.mock : null);
  const [last, setLast] = useState(paper.lastMock);
  const [starting, setStarting] = useState(false);
  const [mockWindow, setMockWindow] = useState<{ show: "setup" | "result"; problem?: string; typed?: Facts } | null>(null);
  /** The mock runs in another tab. This one, from before it began or with this paper's booklet, gets no mark scheme either. */
  const [watched, setWatched] = useState<Mock | null>(!exam && here && paper.mock !== null && paper.mock.end > paper.mock.now ? paper.mock : null);
  const locked = running !== null || watched !== null;
  const tellTabs = useMockTabs((mock) => {
    if (mock.key !== paper.key) return;
    if (mock.ended === null) return setWatched(running ? null : mock);
    setWatched(null);
    if (running) mockEnded(mock);
  });
  const [wantsScheme, setOpen] = useState(paper.startOnScheme);
  const open = wantsScheme && !locked;
  const [starts] = useState(() => ({
    paper: (!paper.startOnScheme && startPage) || 1,
    scheme: (paper.startOnScheme && startPage) || (scheme ? schemePage(scheme.id) : 1),
  }));
  const [pages, setPages] = useState(starts);
  /** The one the reader last opened or touched. */
  const [reading, setReading] = useState<"paper" | "scheme">(paper.startOnScheme ? "scheme" : "paper");
  const [me, setMe] = useState<Me>(paper.me ?? { done: false, saved: false });
  const [message, setMessage] = useState<Message | null>(null);

  const spots = [{ doc, page: pages.paper }, ...(open && scheme ? [{ doc: scheme, page: pages.scheme }] : [])];
  const spot = (reading === "scheme" && spots[1]) || spots[0]!;
  const signInHref = `/login?next=${encodeURIComponent(`/past-papers/file/${spot.doc.id}?page=${spot.page}`)}`;

  function showScheme(to: boolean) {
    if (locked) {
      setMessage({ text: "the mark scheme is locked until your mock ends." });
      if (watched) void unlock(watched);
      return;
    }
    if (!scheme) return setMessage({ text: "no mark scheme for this paper yet" });
    const focused = document.activeElement;
    flushSync(() => {
      setOpen(to);
      setReading(to ? "scheme" : "paper");
    });
    // the pane someone was scrolling with the keyboard is gone: carry on in the other one
    if (focused && focused !== document.body && !focused.getClientRects().length) (to ? schemePane : paperPane).current?.focus();
  }

  /** The tab with the mock may be closed by now, so we ask the server if it is over. */
  async function unlock({ id }: Mock) {
    const answer = await checkMockAction(id).catch(() => null);
    if (!answer?.ok || (answer.mock.ended === null && answer.mock.end > answer.mock.now)) return;
    setWatched(null);
    setMessage(null);
    setOpen(true);
    setReading("scheme");
  }

  /** Brings a page into view that undo just changed, unless it can be seen already. */
  function travel(id: PageId) {
    const [side, page] = [id.slice(0, 2) as Side, Number(id.slice(3))];
    const onScheme = side === "ms" && doc.kind !== "mark_scheme";
    if (onScheme !== open && (onScheme || !paperPane.current || !root.current!.querySelector("#paper-pane")!.getClientRects().length)) showScheme(onScheme);
    const pane = root.current!.querySelector(onScheme ? "#scheme-pane" : "#paper-pane")!;
    const [box, seen] = [pane.querySelector(`[data-page="${page}"]`)?.getBoundingClientRect(), pane.getBoundingClientRect()];
    if (!box || box.bottom < seen.top + 60 || box.top > seen.bottom - 60) (onScheme ? schemePane : paperPane).current?.goTo(page);
  }
  const ink = useInk(paper, root, { onTravel: travel });
  const [making, setMaking] = useState(false);
  /** The page "clear" and "download" are about: the one the reader is on. */
  const side = sideOf(spot.doc.kind);
  const canDraw = paper.key !== null && sideOf(doc.kind) !== null;

  function annotate() {
    if (!paper.me) return setMessage({ text: "sign in to draw on papers. your drawings are kept.", signIn: true });
    setMessage(null);
    ink.turn(!ink.on);
  }

  async function downloadDrawn() {
    if (!ink.store || !side) return;
    const { store } = ink;
    setMessage(null);
    setMaking(true);
    try {
      const drawings = new Map(store.drawnPages(side).map((page) => [page, store.marks(`${side}:${page}`)]));
      download(await drawnPdf(spot.doc.src, drawings), `${paper.subject} ${paper.name} ${spot.doc.label} with my notes.pdf`.toLowerCase().replace(/[^a-z0-9.()]+/g, "-"));
    } catch {
      setMessage({ text: "couldn't make that PDF. check your internet and try again.", bad: true });
    }
    setMaking(false);
  }

  const overlay = (kind: typeof doc.kind) => {
    const { store } = ink;
    const on = sideOf(kind);
    return store && on ? (page: { page: number; width: number; height: number; scale: number }) => <InkPage ink={ink} store={store} side={on} {...page} /> : undefined;
  };

  const quiet = running !== null || starting;
  useShortcuts({ f: quiet ? undefined : full.toggle, m: quiet || doc.kind === "mark_scheme" ? undefined : () => showScheme(!open) });

  async function startMock(facts: Facts) {
    setMockWindow(null);
    setMessage(null);
    setOpen(false);
    setStarting(true);
    const entering = full.enter(); // first: the browser only allows it right after the click
    const answer = await startMockAction({ key: paper.key!, ...facts }).catch((): MockAnswer => ({ ok: false, message: "couldn't start it. check your internet and try again." }));
    await entering;
    setStarting(false);
    if (answer.ok) {
      ink.store?.forget(); // undo must not reach back to what was drawn on the mark scheme
      tellTabs(answer.mock);
      return setRunning(answer.mock);
    }
    await full.leave();
    setMockWindow({ show: "setup", problem: answer.message, typed: facts });
  }

  function mockEnded(mock: Mock) {
    setRunning(null);
    setWatched(null);
    setLast(mock);
    setMockWindow({ show: "result" });
    void full.leave();
  }

  /** Shows at once, and goes back with a message when it couldn't be saved. */
  async function save(change: Partial<Me>) {
    if (!paper.me || !paper.key) return setMessage({ text: "done" in change ? "sign in to tick off papers." : "sign in to save papers for later.", signIn: true });
    setMessage(null);
    setMe((now) => ({ ...now, ...change }));
    const result = await saveProgressAction({ key: paper.key, ...change }).catch((): Saved => ({ ok: false, message: "couldn't save that. check your internet and try again." }));
    if (result.ok) return;
    setMe((now) => ({ ...now, ...("done" in change ? { done: !change.done } : { saved: !change.saved }) }));
    setMessage({ text: result.message, bad: true, signIn: result.signIn });
  }

  async function print(src: string) {
    setMessage(null);
    await printPdf(src).catch(() => setMessage({ text: "couldn't print it just now. download the PDF and print that.", bad: true }));
  }

  return (
    <div ref={root} className={cn("flex min-h-0 flex-1 flex-col bg-black", (full.on || quiet) && "fixed inset-0 z-50")}>
      {running ? (
        <MockRun key={running.id} name={paper.name} session={[paper.session, paper.year].filter(Boolean).join(" ")} mock={running} full={full} signInHref={signInHref} onEnd={(ended) => { tellTabs(ended); mockEnded(ended); }}>
          <ToolButton icon="annotate" label="annotate" on={ink.on} tip={ink.on ? "stop drawing" : "draw on it"} onClick={annotate} />
        </MockRun>
      ) : starting ? (
        <p role="status" className="flex h-16 shrink-0 items-center border-b border-white/10 px-4 font-semibold">starting your mock…</p>
      ) : (
        <Bar
          paper={paper} schemeOpen={open} onScheme={showScheme} me={me} onSave={save} spots={spots} reading={spot.doc.id} signInHref={signInHref}
          fullscreen={full.on} onFullscreen={full.toggle} onPrint={print} onMock={exam ? () => setMockWindow({ show: "setup" }) : undefined}
          onAnnotate={canDraw ? annotate : undefined} annotating={ink.on}
        />
      )}
      {exam ? (
        <Dialog open={mockWindow !== null} onClose={() => setMockWindow(null)} onFocusLost={() => (open ? schemePane : paperPane).current?.focus()} labelledBy="mock-title">
          {mockWindow?.show === "result" && last ? (
            <MockResult
              key={last.id} mock={last} paper={paper} done={me.done} signInHref={signInHref} onMarked={setLast} onDone={() => save({ done: !me.done })} onClose={() => setMockWindow(null)}
              onScheme={() => {
                setMockWindow(null);
                showScheme(true);
                if (last.mark === null) setMessage({ text: "all marked?", result: true });
              }}
            />
          ) : (
            <MockSetup
              paper={paper} last={last} elsewhere={elsewhere} problem={mockWindow?.problem ?? null} before={mockWindow?.typed ?? null} canFullscreen={full.can} signInHref={signInHref} onStart={startMock} onLast={() => setMockWindow({ show: "result" })}
              onEndElsewhere={async () => {
                const answer = await finishMockAction({ id: elsewhere!.id, reason: "finished" }).catch((): MockAnswer => ({ ok: false, message: "couldn't end it. check your internet and try again." }));
                if (!answer.ok) return answer.message;
                tellTabs(answer.mock);
                setElsewhere(null);
                return null;
              }}
            />
          )}
        </Dialog>
      ) : null}
      {ink.state.problem ? (
        <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-surface-2 px-4 py-1.5 text-sm text-danger">
          <p className="py-2">{ink.state.problem.message}</p>
          {ink.state.problem.signIn ? <Link href={signInHref} className="inline-flex h-11 shrink-0 items-center px-2 font-semibold text-white underline underline-offset-4">sign in</Link> : null}
        </div>
      ) : null}
      {message ? (
        <div role={message.bad ? "alert" : "status"} className={cn("flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-surface-2 px-4 py-1.5 text-sm", message.bad ? "text-danger" : "text-white")}>
          <p>{message.text}</p>
          <span className="flex shrink-0 items-center gap-1">
            {message.result ? <button type="button" onClick={() => { setMessage(null); setMockWindow({ show: "result" }); }} className="h-11 px-2 font-semibold text-white underline underline-offset-4">enter your mark</button> : null}
            {message.signIn ? <Link href={signInHref} className="inline-flex h-11 items-center px-2 font-semibold text-white underline underline-offset-4">sign in</Link> : null}
            <button type="button" onClick={() => setMessage(null)} className="h-11 px-2 font-semibold text-white">close</button>
          </span>
        </div>
      ) : null}
      <div className="@container/panes relative flex min-h-0 flex-1">
        <div id="paper-pane" onPointerDownCapture={() => setReading("paper")} onFocusCapture={() => setReading("paper")} className={cn("relative min-w-0", open && "@max-[768px]/panes:hidden")} style={{ flex: open ? `0 0 ${splitBasis(split)}` : "1 1 0%" }}>
          <PdfPane ref={paperPane} src={doc.src} label={doc.label} initialPage={starts.paper} overlay={overlay(doc.kind)} onPage={(page) => setPages((p) => ({ ...p, paper: page }))} />
        </div>
        {scheme ? (
          <>
            <Divider split={split} controls="paper-pane" className={open ? "@max-[768px]/panes:hidden" : "hidden"} />
            <div id="scheme-pane" onPointerDownCapture={() => setReading("scheme")} onFocusCapture={() => setReading("scheme")} className={cn("relative min-w-0 flex-1 duration-150 motion-safe:transition-opacity motion-safe:starting:opacity-0", !open && "hidden")}>
              <PdfPane
                ref={schemePane} src={scheme.src} label={scheme.label} initialPage={starts.scheme} overlay={overlay(scheme.kind)}
                onPage={(page) => {
                  keepSchemePage(scheme.id, page);
                  setPages((p) => ({ ...p, scheme: page }));
                }}
              />
            </div>
          </>
        ) : null}
        {ink.on && ink.store && side ? (
          <>
            <Toolbar ink={ink} store={ink.store} side={side} page={spot.page} making={making} onDownload={downloadDrawn} split={open} />
            <FingerHint gone={ink.state.canUndo} />
          </>
        ) : null}
      </div>
    </div>
  );
}
