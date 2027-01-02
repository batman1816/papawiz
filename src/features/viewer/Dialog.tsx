"use client";

import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";

type Props = {
  open: boolean;
  /** Escape, a click beside it or a button. Left out, only the buttons inside can answer it. */
  onClose?: () => void;
  /** Closed, and the button that opened it is gone: where does the keyboard go? */
  onFocusLost?: () => void;
  /** The id of its title. */
  labelledBy: string;
  className?: string;
  children: ReactNode;
};

/** A window in the middle, over everything. The browser keeps the focus inside and the page behind it dead. */
export function Dialog({ open, onClose, onFocusLost, labelledBy, className, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const was = useRef(false);
  const focusLost = useEffectEvent(() => onFocusLost?.());
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    // the browser gives the focus back by itself, when there is something to give it to
    if (!open && was.current && document.activeElement === document.body) focusLost();
    was.current = open;
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !onClose) e.preventDefault();
      }}
      onCancel={(e) => {
        if (!onClose) e.preventDefault();
      }}
      onClose={() => {
        if (!open) return;
        if (onClose) onClose();
        else ref.current?.showModal(); // some browsers close it on a second Escape, whatever we say
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose?.();
      }}
      className={cn(
        "m-auto max-h-[calc(100dvh-1.5rem)] w-[min(27rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-3xl border border-white/15 bg-surface-2 text-sm text-white shadow-paper backdrop:bg-black/75 motion-safe:transition-opacity motion-safe:duration-150 motion-safe:starting:open:opacity-0",
        className,
      )}
    >
      {/* the padding is in here, so a click on it is not a click beside the window */}
      {open ? <div className="grid gap-5 p-5 sm:p-6">{children}</div> : null}
    </dialog>
  );
}

export function DialogTitle({ id, children, sub }: { id: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <h2 id={id} className="font-display text-3xl font-extrabold tracking-[-0.03em]">{children}</h2>
      {sub ? <p className="mt-1 text-white/70">{sub}</p> : null}
    </div>
  );
}
