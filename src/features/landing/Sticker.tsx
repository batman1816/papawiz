import type { CSSProperties } from "react";

type Props = {
  name: string;
  size?: number;
  rotate?: number;
  className?: string;
  style?: CSSProperties;
  /** Draggable stickers can be thrown around the page. */
  drag?: boolean;
  /** Load straight away instead of lazily (only worth it for stickers in the first screen). */
  priority?: boolean;
};

/**
 * A die-cut 3D emoji sticker (Microsoft Fluent Emoji, MIT licence).
 * The outer element is what gets dragged; the inner image gets the idle float,
 * so the two animations never fight over the same transform.
 *
 * Purely decorative: hidden from assistive tech and never focusable, so dragging
 * needs no keyboard equivalent. Images are WebP at 128px and 256px; the browser
 * picks one for the sticker's size and the screen's pixel density.
 */
export function Sticker({ name, size = 96, rotate = 0, className = "", style, drag = true, priority = false }: Props) {
  return (
    <div
      aria-hidden="true"
      data-sticker
      data-drag={drag ? "" : undefined}
      className={`pointer-events-auto absolute z-20 ${drag ? "cursor-grab active:cursor-grabbing" : ""} ${className}`}
      style={{ width: size, height: size, ...style }}
    >
      <img
        src={`/stickers/${name}.webp`}
        srcSet={`/stickers/${name}-128.webp 128w, /stickers/${name}.webp 256w`}
        sizes={`${size}px`}
        alt=""
        width={size}
        height={size}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
        data-float
        className="sticker block h-full w-full"
        style={{ rotate: `${rotate}deg` }}
      />
    </div>
  );
}
