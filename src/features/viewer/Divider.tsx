"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { setSplit } from "./remembered";
import { clampSplit, DIVIDER, HALF, splitLimits } from "./split";

/** The line between the two papers. Drag it, use the arrow keys, or double-click for half and half. */
export function Divider({ split, controls, className }: { split: number; controls: string; className?: string }) {
  const line = useRef<HTMLDivElement>(null);
  const grabbedAt = useRef(0);
  const [width, setWidth] = useState(0);
  const { min, max } = width ? splitLimits(width) : { min: 0, max: 1 };
  const now = Math.min(max, Math.max(min, split));

  useEffect(() => {
    const row = line.current!.parentElement!;
    const observer = new ResizeObserver(() => setWidth(row.clientWidth));
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grabbedAt.current = e.clientX - e.currentTarget.getBoundingClientRect().left;
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const left = e.clientX - grabbedAt.current - line.current!.parentElement!.getBoundingClientRect().left;
    const to = clampSplit(left / (width - DIVIDER), width);
    if (to !== split) setSplit(to, false);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    const to = { ArrowLeft: now - step, ArrowRight: now + step, Home: min, End: max, Enter: HALF }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setSplit(clampSplit(to, width));
  }

  const percent = Math.round(now * 100);
  return (
    <div
      ref={line}
      role="separator"
      tabIndex={0}
      aria-label="move the line between the paper and the mark scheme"
      aria-orientation="vertical"
      aria-controls={controls}
      aria-valuemin={Math.round(min * 100)}
      aria-valuemax={Math.round(max * 100)}
      aria-valuenow={percent}
      aria-valuetext={`paper ${percent}%, mark scheme ${100 - percent}%`}
      title="drag to resize. double-click for half and half"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={() => setSplit(split)}
      onDoubleClick={() => setSplit(HALF)}
      onKeyDown={onKeyDown}
      style={{ width: DIVIDER }}
      className={cn(
        "group/line relative z-20 grid shrink-0 cursor-col-resize touch-none select-none place-items-center border-x border-white/10 bg-surface-2 transition-colors duration-150 hover:bg-white/15 active:bg-white/15 focus-visible:-outline-offset-2",
        "pointer-coarse:before:absolute pointer-coarse:before:-inset-x-4 pointer-coarse:before:inset-y-0", // a finger needs more than 12px
        className,
      )}
    >
      <span aria-hidden="true" className="grid gap-1 rounded-full bg-white/15 px-[3px] py-2 transition-colors duration-150 group-hover/line:bg-white group-active/line:bg-white [&>i]:size-[3px] [&>i]:rounded-full [&>i]:bg-white group-hover/line:[&>i]:bg-black group-active/line:[&>i]:bg-black">
        <i /><i /><i /><i /><i />
      </span>
    </div>
  );
}
