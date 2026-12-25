import { DisclosureMenu } from "@/components/site/DisclosureMenu";
import { cn } from "@/lib/cn";
import { Crumbs } from "./Crumbs";
import { Icon, type IconName } from "./icons";
import type { Doc, ViewerPaper } from "./paper";
import { Tip, ToolButton, toolClass } from "./ToolButton";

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

/** Tools that arrive with a later step. Editors see them switched off, students don't see them at all. */
const LATER: Array<{ icon: IconName; label: string; step: number; at: string; word?: string }> = [
  { icon: "report", label: "report", step: 3, at: WIDE, word: WORD },
  { icon: "grades", label: "grades", step: 3, at: MID, word: WORD },
  { icon: "mock", label: "mock", step: 4, at: MID, word: WORD },
  { icon: "done", label: "done", step: 3, at: MID, word: WORD },
  { icon: "annotate", label: "annotate", step: 5, at: MID },
];

type SchemeProps = { paper: ViewerPaper; schemeOpen: boolean; onScheme: (open: boolean) => void };
type Props = SchemeProps & { fullscreen: boolean; onFullscreen: () => void; onPrint: (src: string) => void };

export function Bar({ paper, schemeOpen, onScheme, fullscreen, onFullscreen, onPrint }: Props) {
  const later = paper.staff ? LATER : [];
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
          {later.map((t) => (
            <ToolButton key={t.label} icon={t.icon} label={t.label} word={t.word} off className={cn(t.at, t.icon === "report" && "[&>svg]:text-danger")} tip={`${t.label}: coming in step ${t.step}`} />
          ))}
          <MarkScheme paper={paper} schemeOpen={schemeOpen} onScheme={onScheme} />
          {paper.staff ? <ToolButton icon="bookmark" label="bookmark" off className={WIDE} tip="bookmark: coming in step 3" /> : null}
          <ToolButton icon={fullscreen ? "shrink" : "fullscreen"} label={fullscreen ? "leave full screen" : "full screen"} tip={fullscreen ? "leave full screen (F)" : "full screen (F)"} on={fullscreen} onClick={onFullscreen} className={WIDE} />
          <DisclosureMenu label="More" summaryClassName={toolClass()} summary={<><Icon name="more" /><Tip>more</Tip></>} panelClassName="w-60">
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

function MenuButton({ icon, className, ...rest }: { icon: IconName; className?: string; onClick: () => void; children: string }) {
  return (
    <button type="button" data-close className={cn(item, className)} onClick={rest.onClick}>
      <Icon name={icon} />
      {rest.children}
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
