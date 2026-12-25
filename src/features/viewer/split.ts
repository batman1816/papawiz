/** Where the line between the paper and the mark scheme sits: the paper's share of the width, 0 to 1. Pure. */
export const HALF = 0.5;
export const DIVIDER = 12;
export const MIN_PANE = 320;

export function splitLimits(width: number): { min: number; max: number } {
  const min = Math.min(HALF, MIN_PANE / Math.max(width - DIVIDER, 1));
  return { min, max: 1 - min };
}

export function clampSplit(split: number, width: number): number {
  const { min, max } = splitLimits(width);
  return Math.min(max, Math.max(min, split));
}

/** The same limits for the browser's own layout, so a smaller window is right before any script runs. */
export const splitBasis = (split: number) => `clamp(${MIN_PANE}px, calc((100% - ${DIVIDER}px) * ${split}), calc(100% - ${MIN_PANE + DIVIDER}px))`;

export function parseSplit(saved: string | null): number {
  const n = Number(saved);
  return n > 0 && n < 1 ? n : HALF;
}
