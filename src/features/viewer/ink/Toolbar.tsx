"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "../icons";
import { SHAPES } from "./marks";
import type { InkStore, PageId, Side } from "./store";
import { colours, isStyled, RANGE, type Styled, type ToolId } from "./tools";
import type { Ink } from "./useInk";

const TOOLS: { id: ToolId; icon: IconName; label: string; tip?: string; digit?: string }[] = [
  { id: "select", icon: "select", label: "select", tip: "select, move or delete" },
  { id: "pen1", icon: "pen", label: "pen 1", tip: "pen 1 (1)", digit: "1" },
  { id: "pen2", icon: "pen", label: "pen 2", tip: "pen 2 (2)", digit: "2" },
  { id: "hl", icon: "highlighter", label: "highlighter" },
  { id: "erase", icon: "eraser", label: "eraser", tip: "eraser, takes whole lines" },
  { id: "text", icon: "text", label: "text" },
  { id: "shape", icon: "shapes", label: "shapes" },
];
const STATUS = { idle: ["", ""], loading: ["…", "loading your drawings"], saving: ["…", "saving"], saved: ["saved", "saved"], waiting: ["offline", "no internet. kept on this device until you're back"], stuck: ["not saved", "not saved"] } as const;

type Props = {
  ink: Ink;
  store: InkStore;
  /** Where the reader is: "clear page" and "download" are about this. */
  side: Side;
  page: number;
  onDownload: () => void;
  making: boolean;
  /** Two papers side by side: each has its zoom pill at the top, so the tools go below those. */
  split: boolean;
};

/** The floating pill with the pens. It can be dragged out of the way. */
export function Toolbar({ ink, store, side, page, onDownload, making, split }: Props) {
  const id: PageId = `${side}:${page}`;
  const drawn = useSyncExternalStore(store.subscribe, () => store.marks(id).length > 0, () => false);
  const any = useSyncExternalStore(store.subscribe, () => store.drawnPages(side).length > 0, () => false);
  const pill = useRef<HTMLDivElement>(null);
  /** Where it was dragged to, in pixels from the top left of the papers. */
  const [place, setPlace] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const grab = useRef<{ x: number; y: number } | null>(null);
  const [word, says] = STATUS[ink.state.status];

  // the keyboard comes to the tools, and goes back to where it was when they close
  useLayoutEffect(() => {
    const own = pill.current!;
    const before = document.activeElement;
    own.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
    return () => {
      if (own.contains(document.activeElement) && before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  function put(x: number, y: number) {
    const { offsetWidth: width, offsetHeight: height, offsetParent: room } = pill.current!;
    const inside = (n: number, most: number) => Math.max(8, Math.min(n, most - 8));
    setPlace({ x: inside(x, room!.clientWidth - width), y: inside(y, room!.clientHeight - height), width, height });
  }
  const now = () => {
    const [own, room] = [pill.current!.getBoundingClientRect(), pill.current!.offsetParent!.getBoundingClientRect()];
    return { x: own.left - room.left, y: own.top - room.top };
  };
  const handle = {
    onPointerDown(e: ReactPointerEvent) {
      const { x, y } = now();
      grab.current = { x: e.clientX - x, y: e.clientY - y };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: ReactPointerEvent) {
      if (grab.current) put(e.clientX - grab.current.x, e.clientY - grab.current.y);
    },
    onPointerUp: () => void (grab.current = null),
    onPointerCancel: () => void (grab.current = null),
    onKeyDown(e: KeyboardEvent) {
      const by = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key];
      if (!by) return;
      e.preventDefault();
      const { x, y } = now();
      put(x + by[0]!, y + by[1]!);
    },
  };
  const low = place !== null && place.y > 260;

  return (
    <div
      ref={pill}
      // the browser keeps it inside when the window gets smaller
      style={place ? { left: `max(8px, min(${place.x}px, 100% - ${place.width + 8}px))`, top: `max(8px, min(${place.y}px, 100% - ${place.height + 8}px))` } : undefined}
      className={cn("absolute z-20 @max-[720px]/panes:w-[min(100%-1rem,26rem)] @max-[340px]/panes:w-[calc(100%-4px)]", !place && "left-1/2 -translate-x-1/2 @max-[1200px]/panes:top-19 @max-[480px]/panes:top-17", !place && (split ? "top-19" : "top-5"))}
    >
      <div role="toolbar" aria-label="drawing tools" className="flex items-center gap-0.5 rounded-full border border-white/15 bg-surface-2 p-1 shadow-[0_2px_8px_rgb(0_0_0/0.3)] @max-[720px]/panes:grid @max-[720px]/panes:grid-cols-7 @max-[720px]/panes:gap-0 @max-[720px]/panes:rounded-3xl @max-[340px]/panes:p-0.5">
        <Key icon="grip" label="move the tools" tip="drag me" {...handle} className="cursor-grab touch-none text-white/60 active:cursor-grabbing" />
        {TOOLS.map((t) => (
          <Key key={t.id} icon={t.icon} label={t.label} tip={t.tip} on={ink.tool === t.id} aria-expanded={isStyled(t.id) && ink.tool === t.id ? ink.options : undefined} aria-keyshortcuts={t.digit} onClick={() => ink.pick(t.id)}>
            {t.digit ? <span aria-hidden="true" className="absolute right-2 top-1.5 font-mono text-[10px] font-semibold leading-none">{t.digit}</span> : null}
            {isStyled(t.id) ? <span aria-hidden="true" className={cn("absolute bottom-1.5 h-[3px] w-4 rounded-full ring-1", ink.tool === t.id ? "ring-black/15" : "ring-white/35")} style={{ background: ink.kit[t.id].c }} /> : null}
          </Key>
        ))}
        <Split />
        <Key icon="clear" label={`clear page ${page}`} off={!drawn} tip={drawn ? undefined : `page ${page} is empty`} onClick={() => store.change(id, [])} />
        <Key icon="download" label={making ? "making your PDF" : "download with your drawings"} tip={making ? "making your PDF…" : any ? undefined : "draw something first"} off={making || !any} onClick={onDownload} className={making ? "animate-pulse" : undefined} />
        <Split />
        <Key icon="undo" label="undo" off={!ink.state.canUndo} onClick={ink.undo} />
        <Key icon="redo" label="redo" off={!ink.state.canRedo} onClick={ink.redo} />
        <Split />
        <span title={says} className={cn("min-w-14 text-center font-mono text-[11px] @max-[720px]/panes:min-w-0 @max-[720px]/panes:text-[10px]", ink.state.status === "stuck" || ink.state.status === "waiting" ? "text-c1" : "text-white/60")}>
          <span aria-hidden="true">{word}</span>
          <span role="status" className="sr-only">{ink.state.status === "waiting" || ink.state.status === "stuck" ? says : ""}</span>
        </span>
        <Key icon="close" label="stop drawing" tip="stop drawing (Esc)" onClick={() => ink.turn(false)} />
      </div>
      {ink.options && isStyled(ink.tool) ? <Options ink={ink} tool={ink.tool} up={low} /> : null}
    </div>
  );
}

const Split = () => <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line-strong @max-[720px]/panes:hidden" />;

type KeyProps = Omit<ComponentProps<"button">, "disabled"> & { icon: IconName; label: string; tip?: string; on?: boolean; off?: boolean };

function Key({ icon, label, tip, on, off, className, onClick, children, ...rest }: KeyProps) {
  return (
    <button
      type="button" aria-label={label} aria-pressed={on} aria-disabled={off || undefined} onClick={off ? undefined : onClick}
      className={cn("group/key relative grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors duration-150 aria-disabled:cursor-not-allowed aria-disabled:opacity-35 @max-[720px]/panes:w-full", on ? "bg-white text-black" : "hover:bg-white/10", !on && !className?.includes("text-") && "text-white", className)}
      {...rest}
    >
      <Icon name={icon} />
      {children}
      <span aria-hidden="true" className={cn("pointer-events-none absolute left-1/2 top-[calc(100%+10px)] z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/15 bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 transition-opacity duration-150 [@media(hover:none)]:hidden", !rest["aria-expanded"] && "group-hover/key:opacity-100 group-focus-visible/key:opacity-100")}>
        {tip ?? label}
      </span>
    </button>
  );
}

/** Colours and thickness of one tool. */
function Options({ ink, tool, up }: { ink: Ink; tool: Styled; /** Above the tools: there is no room below. */ up: boolean }) {
  const { c, w } = ink.kit[tool];
  const range = RANGE[tool];
  const own = !Object.values(colours(tool)).includes(c);
  const dot = "grid size-9 place-items-center rounded-full pointer-coarse:size-11";
  const ring = (on: boolean) => cn("size-6 rounded-full ring-offset-2 ring-offset-surface-2", on ? "ring-2 ring-white" : "ring-1 ring-white/30");
  return (
    <div role="group" aria-label={`${TOOLS.find((t) => t.id === tool)!.label}: colour and ${range.word}`} className={cn("absolute left-1/2 flex w-max max-w-full -translate-x-1/2 flex-wrap items-center justify-center gap-x-1 gap-y-1 rounded-3xl border border-white/15 bg-surface-2 px-3 py-1 text-white shadow-[0_2px_8px_rgb(0_0_0/0.3)] duration-150 motion-safe:transition-opacity motion-safe:starting:opacity-0", up ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]")}>
      {tool === "shape" ? (
        <span className="flex items-center">
          {SHAPES.map((kind) => (
            <button key={kind} type="button" aria-label={kind === "rect" ? "box" : kind} title={kind === "rect" ? "box" : kind} aria-pressed={ink.kit.kind === kind} onClick={() => ink.pickShape(kind)} className={cn(dot, ink.kit.kind === kind ? "bg-white text-black" : "hover:bg-white/10")}>
              <Icon name={kind} />
            </button>
          ))}
          <Split />
        </span>
      ) : null}
      <span className="flex items-center">
        {Object.entries(colours(tool)).map(([name, value]) => (
          <button key={name} type="button" aria-label={name} title={name} aria-pressed={c === value} onClick={() => ink.restyle(tool, { c: value })} className={dot}>
            <span className={ring(c === value)} style={{ background: value }} />
          </button>
        ))}
        <label title="your own colour" className={cn(dot, "relative cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-c1")}>
          <span className="sr-only">your own colour</span>
          <span className={cn(ring(own), "grid place-items-center font-mono text-sm leading-none")} style={own ? { background: c } : undefined}>{own ? "" : "+"}</span>
          <input type="color" value={c} onChange={(e) => ink.restyle(tool, { c: e.target.value })} className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>
      </span>
      <Split />
      <label className="flex h-11 items-center gap-2.5 px-1">
        <span className="sr-only">{range.word}</span>
        <input type="range" min={range.min} max={range.max} step={range.step} value={w} onChange={(e) => ink.restyle(tool, { w: Number(e.target.value) })} className="h-11 w-28 accent-white" />
        <output className="w-8 font-mono text-xs tabular-nums">{w}</output>
      </label>
    </div>
  );
}

const HINT = "papawiz.viewer.finger-hint";

/** Said once on a touch screen, until the first line is drawn. */
export function FingerHint({ gone }: { gone: boolean }) {
  const [show] = useState(() => {
    try {
      return matchMedia("(pointer: coarse)").matches && !localStorage.getItem(HINT);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!gone) return;
    try {
      localStorage.setItem(HINT, "1");
    } catch {}
  }, [gone]);
  if (!show || gone) return null;
  return <p role="status" className="pointer-events-none absolute bottom-5 left-1/2 z-20 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-full border border-white/15 bg-surface-2 px-4 py-2 text-center text-sm text-white">one finger draws, two fingers move the page</p>;
}
