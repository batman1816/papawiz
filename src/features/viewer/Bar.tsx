"use client";

import { useState } from "react";
import { DisclosureMenu } from "@/components/site/DisclosureMenu";
import { cn } from "@/lib/cn";
import { Crumbs } from "./Crumbs";
import { Grades } from "./Grades";
import { Icon, type IconName } from "./icons";
import type { Doc, Me, ViewerPaper } from "./paper";
import { ReportForm, type Spot } from "./ReportForm";
import { Tip, ToolButton, toolClass } from "./ToolButton";
import { ToolPanel } from "./ToolPanel";

/*
 * Widths are the bar's own, not the window's:
 *   from 1120px  icon + word
 *   from  840px  icons only
 *   from  640px  report, bookmark and full screen are in "more"
 *   below 768px  one paper at a time, so the mark scheme button is a switch
 *   below 640px  only the mark scheme and "more" are left
 */
const WORD = "hidden @[1120px]:inline";
const MID = "@max-[640px]:hidden";
const WIDE = "@max-[840px]:hidden";

type SchemeProps = { paper: ViewerPaper; schemeOpen: boolean; onScheme: (open: boolean) => void };
type Props = SchemeProps & {
  me: Me;
  onSave: (change: Partial<Me>) => void;
  /** The PDFs that are open, and the one the reader was last busy with. */
  spots: Spot[];
  reading: string;
  signInHref: string;
  fullscreen: boolean;
  onFullscreen: () => void;
  onPrint: (src: string) => void;
  /** Left out where a mock makes no sense, like a booklet. */
  onMock?: () => void;
  /** Left out for files that can't be drawn on. */
  onAnnotate?: () => void;
  annotating: boolean;
};

export function Bar({ paper, schemeOpen, onScheme, me, onSave, spots, reading, signInHref, fullscreen, onFullscreen, onPrint, onMock, onAnnotate, annotating }: Props) {
  const [panel, setPanel] = useState<"report" | "grades" | null>(null);
  /** For a button that opens a window under it. */
  const opens = (name: "report" | "grades") => ({ on: panel === name, "aria-pressed": undefined, "aria-expanded": panel === name, "aria-controls": `${name}-panel`, onClick: () => setPanel(panel === name ? null : name) });
  return (
    <div className="@container relative z-30 shrink-0 border-b border-white/10 bg-black">
      <div className="flex h-16 items-center gap-3 px-3 sm:px-4">
        <div className="min-w-0 flex-1">
          <Crumbs items={paper.crumbs} />
          <h1 className="truncate font-sans text-[15px] font-semibold leading-5 tracking-normal text-white">
            {paper.name}
            <span className="max-[480px]:sr-only">
              {" · "}
              <span className={schemeOpen ? "@max-[768px]:hidden" : undefined}>{paper.doc.label}</span>
              {schemeOpen ? <><span className="@max-[768px]:hidden"> + </span>mark scheme</> : null}
            </span>
          </h1>
        </div>
        <div role="toolbar" aria-label="Paper tools" className="flex shrink-0 items-center gap-1.5">
          <ToolPanel id="report-panel" label="report a problem" open={panel === "report"} onClose={() => setPanel(null)} button={<ToolButton icon="report" label="report" word={WORD} tip="something wrong with it?" className={cn(WIDE, "[&>svg]:text-danger")} {...opens("report")} />}>
            <ReportForm spots={spots} reading={reading} hasScheme={paper.scheme !== null || paper.doc.kind === "mark_scheme"} signedIn={paper.me !== null} signInHref={signInHref} open={panel === "report"} onClose={() => setPanel(null)} />
          </ToolPanel>
          {paper.key ? (
            <ToolPanel id="grades-panel" label="grade boundaries" open={panel === "grades"} onClose={() => setPanel(null)} button={<ToolButton icon="grades" label="grades" word={WORD} tip="grade boundaries" className={MID} {...opens("grades")} />}>
              <Grades boundaries={paper.boundaries} paperKey={paper.key} thresholds={paper.thresholds} />
            </ToolPanel>
          ) : null}
          {onMock ? <ToolButton icon="mock" label="mock" word={WORD} tip="do it as a real exam" aria-pressed={undefined} aria-haspopup="dialog" onClick={onMock} className={MID} /> : null}
          {paper.key ? <ToolButton icon={me.done ? "doneOn" : "done"} label="done" word={WORD} on={me.done} tip={me.done ? "done. take the win" : "mark as done"} onClick={() => onSave({ done: !me.done })} className={MID} /> : null}
          {onAnnotate ? <ToolButton icon="annotate" label="annotate" on={annotating} tip={annotating ? "stop drawing" : "draw on it"} onClick={onAnnotate} className={MID} /> : null}
          <MarkScheme paper={paper} schemeOpen={schemeOpen} onScheme={onScheme} />
          {paper.key ? <ToolButton icon={me.saved ? "bookmarkOn" : "bookmark"} label="bookmark" on={me.saved} tip={me.saved ? "saved" : "save for later"} onClick={() => onSave({ saved: !me.saved })} className={WIDE} /> : null}
          <ToolButton icon={fullscreen ? "shrink" : "fullscreen"} label={fullscreen ? "leave full screen" : "full screen"} tip={fullscreen ? "leave full screen (F)" : "full screen (F)"} on={fullscreen} onClick={onFullscreen} className={WIDE} />
          <DisclosureMenu label="More" summaryClassName={toolClass()} summary={<><Icon name="more" /><Tip>more</Tip></>} panelClassName="w-60">
            {paper.key ? (
              <>
                <MenuButton icon={me.done ? "doneOn" : "done"} on={me.done} onClick={() => onSave({ done: !me.done })} className="@[640px]:hidden">done</MenuButton>
                <MenuButton icon={me.saved ? "bookmarkOn" : "bookmark"} on={me.saved} onClick={() => onSave({ saved: !me.saved })} className="@[840px]:hidden">bookmark</MenuButton>
                <MenuButton icon="grades" onClick={() => setPanel("grades")} className="@[640px]:hidden">grades</MenuButton>
              </>
            ) : null}
            {onAnnotate ? <MenuButton icon="annotate" on={annotating} onClick={onAnnotate} className="@[640px]:hidden">annotate</MenuButton> : null}
            {onMock ? <MenuButton icon="mock" onClick={onMock} className="@[640px]:hidden">mock</MenuButton> : null}
            <MenuButton icon="report" onClick={() => setPanel("report")} className="@[840px]:hidden [&>svg]:text-danger">report a problem</MenuButton>
            <MenuButton icon={fullscreen ? "shrink" : "fullscreen"} onClick={onFullscreen} className="@[840px]:hidden">{fullscreen ? "leave full screen" : "full screen"}</MenuButton>
            <DocItems doc={paper.doc} named={schemeOpen} onPrint={onPrint} className={schemeOpen ? "@max-[768px]:hidden" : undefined} />
            {schemeOpen && paper.scheme ? <DocItems doc={paper.scheme} named onPrint={onPrint} /> : null}
          </DisclosureMenu>
        </div>
      </div>
    </div>
  );
}

const item = "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium text-white hover:bg-white/10";

/** `on` is for the ones that switch something on and off. */
function MenuButton({ icon, on, onClick, className, children }: { icon: IconName; on?: boolean; onClick: () => void; className?: string; children: string }) {
  return (
    <button type="button" data-close aria-pressed={on} onClick={onClick} className={cn(item, "[--tick:#000]", className)}>
      <Icon name={icon} />
      {children}
      {on ? <span aria-hidden="true" className="ml-auto font-mono text-xs text-white/60">on</span> : null}
    </button>
  );
}

/** Download and print for a paper that is on screen. */
function DocItems({ doc, named, onPrint, className }: { doc: Doc; named: boolean; onPrint: (src: string) => void; className?: string }) {
  return (
    <>
      <a href={`${doc.src}?download=1`} className={cn(item, className)}><Icon name="download" />{named ? `download ${doc.label}` : "download PDF"}</a>
      <MenuButton icon="print" onClick={() => onPrint(doc.src)} className={className}>{named ? `print ${doc.label}` : "print"}</MenuButton>
    </>
  );
}

const loud = "group/tool relative inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors duration-150 @max-[768px]:hidden";
const solid = "border-accent bg-accent text-black hover:bg-accent-ink";
const soft = "border-accent bg-accent-soft text-accent hover:bg-accent/20";

/** The one loud button. While the mark scheme is open it is only an outline, and closes it again. */
function MarkScheme({ paper, schemeOpen: open, onScheme }: SchemeProps) {
  if (paper.doc.kind === "mark_scheme") return null; // nothing to put beside it
  if (!paper.scheme) {
    return (
      <button type="button" aria-disabled="true" aria-label="no mark scheme for this paper yet" onClick={() => onScheme(true)} className={toolClass(false, "px-4")}>
        <Icon name="split" />
        mark scheme
        <Tip>no mark scheme for this paper yet</Tip>
      </button>
    );
  }
  const sides = [
    { open: false, word: paper.doc.kind === "question_paper" ? "paper" : paper.doc.label },
    { open: true, word: "mark scheme" },
  ];
  return (
    <>
      <button type="button" aria-label={open ? "qp · ms, close the mark scheme" : "mark scheme"} aria-expanded={open} aria-controls="scheme-pane" aria-keyshortcuts="M" onClick={() => onScheme(!open)} className={cn(loud, open ? soft : solid)}>
        <Icon name="split" />
        {/* both words take their space, so nothing in the bar moves when it changes */}
        <span className="grid justify-items-center *:col-start-1 *:row-start-1">
          <span className={open ? "invisible" : undefined}>mark scheme</span>
          <span className={open ? undefined : "invisible"}>qp · ms</span>
        </span>
        <kbd aria-hidden="true" className={cn("hidden rounded-md px-1.5 font-mono text-[11px] leading-5 @[840px]:inline", open ? "bg-accent/20" : "bg-black/15")}>M</kbd>
        <Tip>{open ? "close the mark scheme (M)" : "open it beside the paper (M)"}</Tip>
      </button>
      <div role="group" aria-label="show" className="flex shrink-0 rounded-full bg-white/[0.04] ring-1 ring-inset ring-line-strong @[768px]:hidden">
        {sides.map((side) => {
          const on = side.open === open;
          return (
            <button key={side.word} type="button" aria-pressed={on} onClick={() => onScheme(side.open)} className={cn("h-11 whitespace-nowrap rounded-full border px-3 text-sm font-semibold @max-[380px]:px-2 @max-[380px]:text-[13px] transition-colors duration-150", side.open ? (on ? soft : solid) : on ? "border-transparent bg-white/15 text-white" : "border-transparent text-white/70 hover:text-white")}>
              {side.word}
            </button>
          );
        })}
      </div>
    </>
  );
}
