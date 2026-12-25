import Link from "next/link";
import { DisclosureMenu } from "@/components/site/DisclosureMenu";
import { cn } from "@/lib/cn";
import { Crumbs } from "./Crumbs";
import { Icon, type IconName } from "./icons";
import type { ViewerPaper } from "./paper";
import { Tip, ToolButton, toolClass } from "./ToolButton";

/*
 * Widths are the bar's own, not the window's:
 *   from 1120px  icon + word
 *   from  840px  icons only
 *   from  640px  report, bookmark and full screen are in "more"
 *   below 640px  only the mark scheme and "more" are left
 */
const WORD = "hidden @[1120px]:inline";
const MID = "hidden @[640px]:inline-flex";
const WIDE = "hidden @[840px]:inline-flex";

/** Tools that arrive with a later step. Editors see them switched off, students don't see them at all. */
const LATER: Array<{ icon: IconName; label: string; step: number; at: string; word?: string }> = [
  { icon: "report", label: "report", step: 3, at: WIDE, word: WORD },
  { icon: "grades", label: "grades", step: 3, at: MID, word: WORD },
  { icon: "mock", label: "mock", step: 4, at: MID, word: WORD },
  { icon: "done", label: "done", step: 3, at: MID, word: WORD },
  { icon: "annotate", label: "annotate", step: 5, at: MID },
];

type Props = { paper: ViewerPaper; fullscreen: boolean; onFullscreen: () => void; onPrint: () => void };

export function Bar({ paper, fullscreen, onFullscreen, onPrint }: Props) {
  const later = paper.staff ? LATER : [];
  return (
    <div className="@container relative z-30 shrink-0 border-b border-white/10 bg-black">
      <div className="flex h-16 items-center gap-3 px-3 sm:px-4">
        <div className="min-w-0 flex-1">
          <Crumbs items={paper.crumbs} />
          <h1 className="truncate font-sans text-[15px] font-semibold leading-5 tracking-normal text-white">
            {paper.name}
            <span className="max-[430px]:sr-only"> · {paper.doc.label}</span>
          </h1>
        </div>
        <div role="toolbar" aria-label="Paper tools" className="flex shrink-0 items-center gap-1.5">
          {later.map((t) => (
            <ToolButton key={t.label} icon={t.icon} label={t.label} word={t.word} off className={cn(t.at, t.icon === "report" && "[&>svg]:text-danger")} tip={`${t.label}: coming in step ${t.step}`} />
          ))}
          <MarkScheme paper={paper} />
          {paper.staff ? <ToolButton icon="bookmark" label="bookmark" off className={WIDE} tip="bookmark: coming in step 3" /> : null}
          <ToolButton icon={fullscreen ? "shrink" : "fullscreen"} label={fullscreen ? "leave full screen" : "full screen"} tip={fullscreen ? "leave full screen (F)" : "full screen (F)"} on={fullscreen} onClick={onFullscreen} className={WIDE} />
          <DisclosureMenu label="More" summaryClassName={toolClass()} summary={<><Icon name="more" /><Tip>more</Tip></>} panelClassName="w-60">
            <MenuButton icon={fullscreen ? "shrink" : "fullscreen"} onClick={onFullscreen} className="@[840px]:hidden">{fullscreen ? "leave full screen" : "full screen"}</MenuButton>
            <a href={`${paper.doc.src}?download=1`} className={item}><Icon name="download" />download PDF</a>
            <MenuButton icon="print" onClick={onPrint}>print</MenuButton>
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

const loud = "inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors duration-150";

/** The one loud button. Until the split view (step 2) it moves between the two papers. */
function MarkScheme({ paper }: { paper: ViewerPaper }) {
  const onScheme = paper.doc.kind === "mark_scheme";
  const other = onScheme ? paper.questionPaperId : paper.markSchemeId;
  const text = onScheme ? "question paper" : "mark scheme";
  if (!other) {
    if (onScheme) return null;
    return (
      <button type="button" aria-disabled="true" aria-label="no mark scheme for this paper yet" className={toolClass(false, "px-4")}>
        <Icon name="split" />
        mark scheme
        <Tip>no mark scheme for this paper yet</Tip>
      </button>
    );
  }
  return (
    <Link href={`/past-papers/file/${other}`} className={cn(loud, "bg-accent text-black hover:bg-accent-ink")} aria-keyshortcuts="M">
      <Icon name="split" />
      {text}
      <kbd aria-hidden="true" className="hidden rounded-md bg-black/15 px-1.5 font-mono text-[11px] leading-5 @[840px]:inline">M</kbd>
    </Link>
  );
}
