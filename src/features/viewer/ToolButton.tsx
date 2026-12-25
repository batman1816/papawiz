import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icons";

export const toolClass = (on = false, className?: string) =>
  cn(
    "group/tool relative inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border text-sm font-semibold transition-colors duration-150",
    "aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
    on ? "border-white bg-white text-black hover:bg-white/85" : "border-line-strong bg-white/[0.04] text-white hover:bg-white/10",
    className,
  );

/** The small name under an icon button, on hover and keyboard focus. */
export function Tip({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute right-0 top-[calc(100%+8px)] z-50 rounded-lg border border-white/15 bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover/tool:opacity-100 group-focus-visible/tool:opacity-100 [@media(hover:none)]:hidden">
      {children}
    </span>
  );
}

type Props = Omit<ComponentProps<"button">, "disabled"> & {
  icon: IconName;
  label: string;
  /** Shown under the button; the label is used when the word itself is hidden. */
  tip?: string;
  on?: boolean;
  /** Width classes for the word: left out, the button is an icon only. */
  word?: string;
  off?: boolean;
};

/** One tool in the bar. `off` keeps it focusable, so its tip can say why. */
export function ToolButton({ icon, label, tip, on, word, off, className, onClick, ...rest }: Props) {
  return (
    <button type="button" aria-label={label} aria-pressed={on} aria-disabled={off || undefined} onClick={off ? undefined : onClick} className={toolClass(on, cn(word && "@[1120px]:px-4", className))} {...rest}>
      <Icon name={icon} />
      {word ? <span className={word}>{label}</span> : null}
      {rest["aria-expanded"] ? null : <Tip>{tip ?? label}</Tip>}
    </button>
  );
}
