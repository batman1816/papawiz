"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Props = {
  /** The tool's button in the bar. It may be hidden for lack of room: then the panel hangs from "more". */
  button: ReactNode;
  id: string;
  label: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
};

/** A small window under a tool in the bar. The paper stays visible around it. Escape, an outside click or the button closes it. */
export function ToolPanel({ button, id, label, open, onClose, children }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(0);
  // once opened it stays mounted and hidden: a click on the paper closes it, and must not lose what was typed
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);

  const trigger = () => {
    const own = wrap.current!.firstElementChild!;
    return own.getClientRects().length ? (own as HTMLElement) : wrap.current!.closest("[role=toolbar]")!.querySelector("summary")!;
  };

  const place = useEffectEvent(() => setLeft(trigger().getBoundingClientRect().left));
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const watch = new ResizeObserver(() => place());
    watch.observe(wrap.current!.closest("[role=toolbar]")!.parentElement!);
    return () => watch.disconnect();
  }, [open]);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    onClose();
    trigger().focus();
  });
  const onPointer = useEffectEvent((e: PointerEvent) => {
    if (e.target instanceof Node && !wrap.current!.contains(e.target)) onClose();
  });
  useEffect(() => {
    if (!open) return;
    panel.current!.focus({ preventScroll: true });
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div ref={wrap} className="contents">
      {button}
      {used ? (
        <div
          ref={panel}
          id={id}
          hidden={!open}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          style={{ left: `clamp(1rem, ${left}px, calc(100cqw - min(21rem, 100cqw - 2rem) - 1rem))` }}
          className="absolute top-[calc(100%+8px)] z-50 max-h-[calc(100dvh-9rem)] w-[min(21rem,calc(100cqw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-surface-2 p-4 text-sm shadow-paper duration-150 focus-visible:outline-none motion-safe:transition-opacity motion-safe:starting:opacity-0"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** One choice out of a few, as pills. */
export function Choices<T extends string | number>({ name, legend, options, value, onChange, hideLegend }: { name: string; legend: string; options: ReadonlyArray<{ value: T; text: string }>; value: T | null; onChange: (value: T) => void; hideLegend?: boolean }) {
  return (
    <fieldset>
      <legend className={hideLegend ? "sr-only" : "mb-2 text-white/70"}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className="inline-flex h-11 cursor-pointer items-center rounded-full border border-line-strong px-3.5 font-semibold text-white/85 transition-colors duration-150 hover:bg-white/10 has-checked:border-white has-checked:bg-white has-checked:text-black has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} className="sr-only" />
            {o.text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
