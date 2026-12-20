import type { CSSProperties } from "react";

type Props = {
  name: string;
  size?: number;
  rotate?: number;
  className?: string;
  style?: CSSProperties;
  /** Draggable stickers can be thrown around the page. */
  drag?: boolean;
};

/**
 * A die-cut 3D emoji sticker (Microsoft Fluent Emoji, MIT licence).
 * The outer element is what gets dragged; the inner image gets the idle float,
 * so the two animations never fight over the same transform.
 */
export function Sticker({ name, size = 96, rotate = 0, className = "", style, drag = true }: Props) {
  return (
    <div
      aria-hidden="true"
      data-sticker
      data-drag={drag ? "" : undefined}
      className={`pointer-events-auto absolute z-20 ${drag ? "cursor-grab active:cursor-grabbing" : ""} ${className}`}
      style={{ width: size, height: size, ...style }}
    >
      <img
        src={`/stickers/${name}.png`}
        alt=""
        width={size}
        height={size}
        draggable={false}
        data-float
        className="sticker block h-full w-full"
        style={{ rotate: `${rotate}deg` }}
      />
    </div>
  );
}
