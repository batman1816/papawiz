"use client";

import { memo, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { Icon } from "../icons";
import { boxOf, LINE_HEIGHT, moved, simplify, svgPath, TEXT_MAX, topmost, touches, wrap, type Mark, type Point, type Shape, type Stroke, type Words } from "./marks";
import type { InkStore, PageId, Side } from "./store";
import { HIGHLIGHT, isHighlight, measure, TEXT_WEIGHT, type Style } from "./tools";
import type { Ink } from "./useInk";

type Props = { ink: Ink; store: InkStore; side: Side; page: number; width: number; height: number; /** CSS pixels per point. */ scale: number };
const NONE: Mark[] = [];

/** The drawings on one page, and the hand that makes them. */
export function InkPage(props: Props) {
  const { ink, store, side, page } = props;
  const id: PageId = `${side}:${page}`;
  const marks = useSyncExternalStore(store.subscribe, () => store.marks(id), () => NONE);
  if (ink.on) return <Desk {...props} id={id} marks={marks} />;
  return marks.length ? <Drawn {...props} marks={marks} /> : null;
}

/** Lines are drawn in points and stretched by the browser, so they stay in place at every zoom. */
function Drawn({ marks, page, width, height, scale }: Pick<Props, "page" | "width" | "height" | "scale"> & { marks: Mark[] }) {
  const view = `0 0 ${width / scale} ${height / scale}`;
  const lines = (which: Mark[]) => which.map((m, i) => (m.t === "text" ? null : <Line key={i} mark={m} />));
  const bright = marks.filter(isHighlight);
  const sheet = "pointer-events-none absolute inset-0 z-[1] size-full";
  return (
    <>
      {bright.length ? <svg aria-hidden="true" viewBox={view} className={cn(sheet, "mix-blend-multiply")} style={{ opacity: HIGHLIGHT }}>{lines(bright)}</svg> : null}
      <svg role="img" aria-label={`your drawings on page ${page}`} viewBox={view} className={sheet}>{lines(marks.filter((m) => !isHighlight(m)))}</svg>
      {marks.map((m, i) => (m.t === "text" ? <p key={i} className="pointer-events-none absolute z-[1] m-0 whitespace-pre font-sans tracking-normal" style={letters(m, m.p, scale)}>{m.x}</p> : null))}
    </>
  );
}

const Line = memo(function Line({ mark }: { mark: Mark }) {
  return <path d={svgPath(mark)} fill="none" stroke={mark.c} strokeWidth={mark.w} strokeLinecap="round" strokeLinejoin="round" />;
});

const letters = (style: Style, [x = 0, y = 0]: number[], scale: number) => ({ left: x * scale, top: y * scale, color: style.c, fontSize: style.w * scale, fontWeight: TEXT_WEIGHT, lineHeight: LINE_HEIGHT });

/** What the hand is doing between down and up. */
type Hand = { pointer: number; kind: string; from: Point } & (
  | { does: "line"; raw: number[]; style: Style; t: Stroke["t"] }
  | { does: "shape"; mark: Shape }
  | { does: "erase"; last: Point; gone: Set<Mark> }
  | { does: "move"; mark: Mark; again: boolean }
);
type Editor = { style: Style; at: number[]; text: string; old: Words | null };

/** Room for at least a few words when someone clicks close to the right edge. */
const TEXT_ROOM = 130;
const ERASER = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='22'%3E%3Ccircle cx='11' cy='11' r='9' fill='%23fff8' stroke='%23000' stroke-width='1.5'/%3E%3C/svg%3E\") 11 11, cell";

function Desk({ ink, store, id, marks, page, width, height, scale }: Props & { id: PageId; marks: Mark[] }) {
  const layer = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const hand = useRef<Hand | null>(null);
  const [live, setLive] = useState<Mark | null>(null);
  const [gone, setGone] = useState<ReadonlySet<Mark> | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  /** This press closed the text that was open, so it shouldn't open another. */
  const closing = useRef(false);
  const done = useRef<Editor | null>(null);
  const paper = { width: width / scale, height: height / scale };
  const { tool, kit } = ink;
  const selected = ink.selected?.id === id && marks.includes(ink.selected.mark) ? ink.selected.mark : null;

  const spot = (e: { clientX: number; clientY: number }): Point => {
    const box = layer.current!.getBoundingClientRect();
    return { x: Math.min(Math.max((e.clientX - box.left) / scale, 0), paper.width), y: Math.min(Math.max((e.clientY - box.top) / scale, 0), paper.height) };
  };
  const reach = (kind: string) => (kind === "touch" ? 14 : 6) / scale;

  function letGo() {
    hand.current = null;
    setLive(null);
    setGone(null);
  }

  function rub(h: Extract<Hand, { does: "erase" }>, to: Point) {
    const near = reach(h.kind);
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - h.last.x, to.y - h.last.y) / near));
    for (let i = 1; i <= steps; i++) {
      const at = { x: h.last.x + ((to.x - h.last.x) * i) / steps, y: h.last.y + ((to.y - h.last.y) * i) / steps };
      for (const m of marks) if (!h.gone.has(m) && touches(m, at, near, measure)) h.gone.add(m);
    }
    h.last = to;
    setGone(new Set(h.gone));
  }

  function down(e: ReactPointerEvent) {
    closing.current = editor !== null;
    if (editor) finish();
    if (e.pointerType === "pen") ink.sawStylus();
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const busy = hand.current;
    if (busy?.kind === "touch") letGo(); // a second finger means zoom, a stylus means that was the resting hand
    if (busy && e.pointerType !== "pen") return;
    if (tool === "text" || closing.current) return;
    if (e.pointerType === "touch" && ink.stylus && tool !== "select") return;
    ink.closeOptions();
    const at = spot(e);
    const start = { pointer: e.pointerId, kind: e.pointerType, from: at };
    if (tool === "select") {
      const mark = topmost(marks, at, reach(e.pointerType), measure);
      ink.select(mark ? { id, mark } : null);
      if (!mark) return;
      hand.current = { ...start, does: "move", mark, again: mark === selected };
    } else if (tool === "erase") {
      const h = { ...start, does: "erase" as const, last: at, gone: new Set<Mark>() };
      hand.current = h;
      rub(h, at);
    } else if (tool === "shape") {
      hand.current = { ...start, does: "shape", mark: { t: kit.kind, ...kit.shape, p: [at.x, at.y, at.x, at.y] } };
    } else {
      const style = kit[tool];
      const t = tool === "hl" ? "hl" : "pen";
      hand.current = { ...start, does: "line", raw: [at.x, at.y], style, t };
      setLive({ t, ...style, p: [at.x, at.y] });
    }
    layer.current!.setPointerCapture(e.pointerId);
  }

  function move(e: ReactPointerEvent) {
    const h = hand.current;
    if (!h || h.pointer !== e.pointerId) return;
    if (h.does === "line") {
      const seen = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const each of seen.length ? seen : [e]) {
        const at = spot(each);
        const [x, y] = h.raw.slice(-2) as [number, number];
        if (Math.hypot(at.x - x, at.y - y) < 0.4) continue;
        h.raw.push(x + (at.x - x) * 0.7, y + (at.y - y) * 0.7); // takes the shake out of a hand
      }
      const at = spot(e);
      setLive({ t: h.t, ...h.style, p: [...h.raw, at.x, at.y] });
      return;
    }
    const at = spot(e);
    if (h.does === "erase") rub(h, at);
    else if (h.does === "shape") {
      h.mark = { ...h.mark, p: [h.from.x, h.from.y, ...pull(h.mark.t, h.from, at, e.shiftKey)] };
      setLive(h.mark);
    } else if (live || Math.hypot(at.x - h.from.x, at.y - h.from.y) * scale > 4) setLive(moved(h.mark, at.x - h.from.x, at.y - h.from.y, paper, measure));
  }

  function up(e: ReactPointerEvent) {
    const h = hand.current;
    if (!h || h.pointer !== e.pointerId) return;
    if (e.type === "pointercancel" && h.kind === "touch") return letGo(); // the browser took the finger over
    const at = spot(e);
    if (h.does === "line") {
      const p = simplify([...h.raw, at.x, at.y]);
      const dot = p.length === 4 && p[0] === p[2] && p[1] === p[3];
      store.change(id, [...marks, { t: h.t, ...h.style, p: dot ? p.slice(0, 2) : p }]);
    } else if (h.does === "erase") {
      if (h.gone.size) store.change(id, marks.filter((m) => !h.gone.has(m)));
    } else if (h.does === "shape") {
      const p = h.mark.p.map((n) => Math.round(n * 10) / 10);
      if (Math.hypot(p[2]! - p[0]!, p[3]! - p[1]!) * scale > 6) store.change(id, [...marks, { ...h.mark, p }]);
    } else if (live) {
      store.change(id, marks.map((m) => (m === h.mark ? live : m)));
      ink.select({ id, mark: live });
    } else if (h.again && h.mark.t === "text") write(h.mark);
    letGo();
  }

  /** Opens a text to type in. In the click itself, or an iPhone won't show its keyboard. */
  function write(old: Words | null, at?: Point) {
    const style = old ? { c: old.c, w: old.w } : kit.text;
    const p = old?.p ?? [Math.max(0, Math.min(at!.x, paper.width - TEXT_ROOM)), Math.max(0, at!.y - (style.w * LINE_HEIGHT) / 2)];
    ink.select(null);
    ink.closeOptions();
    flushSync(() => setEditor({ style, at: p, text: old?.x ?? "", old }));
    area.current?.focus({ preventScroll: true });
  }

  function click(e: React.MouseEvent) {
    if (tool !== "text" || closing.current) return;
    const at = spot(e);
    const old = topmost(marks.filter((m) => m.t === "text"), at, 2, measure) as Words | undefined;
    write(old ?? null, at);
  }

  function finish() {
    if (!editor || done.current === editor) return;
    done.current = editor;
    const { old, style, at, text } = editor;
    setEditor(null);
    const x = wrap(text, style.w, paper.width - at[0]!, measure);
    if (x === (old?.x ?? "")) return;
    const now = store.marks(id);
    if (!x.trim()) return store.change(id, now.filter((m) => m !== old));
    const mark = moved<Words>({ t: "text", ...style, p: at, x }, 0, 0, paper, measure);
    store.change(id, old && now.includes(old) ? now.map((m) => (m === old ? mark : m)) : [...now, mark]);
  }

  // scrolled away, switched off or refreshed while typing: keep the words
  const keep = useEffectEvent(finish);
  useEffect(() => {
    const putAway = () => keep();
    store.leaving.add(putAway);
    return () => {
      store.leaving.delete(putAway);
      keep();
    };
  }, [store]);

  /*
   * Who gets a finger: the drawing or the scrolling? `touch-action` says so before it comes down. Once a stylus was used,
   * fingers scroll. The stylus itself would too, so its touch is stopped here, and on Windows (no touch events for a stylus)
   * while it still hovers.
   */
  const scrolls = ink.stylus || tool === "select" || tool === "text";
  useEffect(() => {
    const el = layer.current!;
    const stop = (e: TouchEvent) => {
      if (hand.current && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", stop, { passive: false });
    return () => el.removeEventListener("touchstart", stop);
  }, []);
  const hover = (near: boolean) => (e: ReactPointerEvent) => {
    if (e.pointerType !== "pen") return;
    if (!ink.stylus) ink.sawStylus();
    layer.current!.style.touchAction = near || !scrolls ? "none" : "pan-x pan-y";
  };

  const hidden = (m: Mark) => gone?.has(m) || (live && hand.current?.does === "move" && m === hand.current.mark) || m === editor?.old;
  const shown = [...marks.filter((m) => !hidden(m)), ...(live ? [live] : [])];
  const outline = live && selected ? live : selected;
  const box = outline && boxOf(outline, measure);
  return (
    <>
      <Drawn marks={shown} page={page} width={width} height={height} scale={scale} />
      <div
        ref={layer}
        data-ink-layer={page}
        onPointerDown={down}
        onPointerMove={(e) => {
          if (!hand.current) hover(true)(e);
          move(e);
        }}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={hover(false)}
        onClick={click}
        className="absolute inset-0 z-[2] select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]"
        style={{ touchAction: scrolls ? "pan-x pan-y" : "none", cursor: tool === "select" ? "default" : tool === "text" ? "text" : tool === "erase" ? ERASER : "crosshair" }}
      />
      {box ? (
        <div aria-hidden="true" className="pointer-events-none absolute z-[3] rounded border-[1.5px] border-dashed border-[#1d5fe0]" style={{ left: box.left * scale - 4, top: box.top * scale - 4, width: (box.right - box.left) * scale + 8, height: (box.bottom - box.top) * scale + 8 }} />
      ) : null}
      {box && !live ? (
        <button
          type="button" onClick={ink.remove} aria-label="delete it" title="delete it (Del)"
          className="absolute z-[3] grid size-9 place-items-center rounded-full border border-white/15 bg-surface-2 text-white hover:bg-black pointer-coarse:size-11"
          style={{ left: Math.max(4, Math.min(box.right * scale + 8, width - 48)), top: Math.max(4, Math.min(box.top * scale - 44, height - 48)) }}
        >
          <Icon name="clear" />
        </button>
      ) : null}
      {editor ? <TextArea key={editor.old ? "old" : editor.at.join()} ref={area} editor={editor} room={paper.width - editor.at[0]!} scale={scale} onType={(text) => setEditor({ ...editor, text })} onDone={finish} /> : null}
    </>
  );
}

/** Where a shape ends. With shift: a square, a circle, or a line in steps of 45 degrees. */
function pull(kind: Shape["t"], from: Point, to: Point, straight: boolean): [number, number] {
  if (!straight) return [to.x, to.y];
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (kind === "rect" || kind === "oval") {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return [from.x + side * (Math.sign(dx) || 1), from.y + side * (Math.sign(dy) || 1)];
  }
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const long = Math.hypot(dx, dy);
  return [from.x + long * Math.cos(angle), from.y + long * Math.sin(angle)];
}

/** An iPhone zooms the whole page into a field with letters under 16px, so small ones are typed at 16 and shrunk. */
function TextArea({ ref, editor: { style, at, text }, room, scale, onType, onDone }: { ref: React.Ref<HTMLTextAreaElement>; editor: Editor; room: number; scale: number; onType: (text: string) => void; onDone: () => void }) {
  const size = style.w * scale;
  const shrink = Math.min(1, size / 16);
  const lines = wrap(`${text}.`, style.w, room, measure).split("\n");
  const wide = Math.min(room, Math.max(style.w * 5, ...lines.map((l) => measure(l, style.w) + style.w)));
  return (
    <textarea
      ref={ref} value={text} maxLength={TEXT_MAX} aria-label="your text" spellCheck={false} autoComplete="off" autoCapitalize="off"
      onChange={(e) => onType(e.target.value)} onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.blur();
      }}
      className="absolute z-[3] m-0 block resize-none overflow-hidden whitespace-pre-wrap border-0 bg-transparent p-0 font-sans tracking-normal outline-dashed outline-[1.5px] outline-offset-4 outline-[#1d5fe0]"
      style={{ ...letters(style, at, scale), fontSize: size / shrink, width: (wide * scale) / shrink, height: (lines.length * style.w * LINE_HEIGHT * scale) / shrink, transform: `scale(${shrink})`, transformOrigin: "0 0", caretColor: style.c }}
    />
  );
}
