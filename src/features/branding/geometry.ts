/** Watermark placement maths. Pure, in PDF points (origin bottom-left, y up). */
import type { WatermarkSettings } from "./types";

export type Size = { w: number; h: number };
export type Placement = { cx: number; cy: number; scale: number };

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Bounding box of a w x h rectangle rotated by `deg` about its centre. */
export function rotatedBounds(w: number, h: number, deg: number): Size {
  const a = rad(deg);
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return { w: w * c + h * s, h: w * s + h * c };
}

/**
 * Bottom-left origin to hand to pdf-lib (which rotates about that corner, counter-clockwise) so a w x h box
 * ends up centred on (cx, cy) after turning `deg` degrees.
 */
export function originForCentre(cx: number, cy: number, w: number, h: number, deg: number): { x: number; y: number } {
  const a = rad(deg);
  return {
    x: cx - ((w / 2) * Math.cos(a) - (h / 2) * Math.sin(a)),
    y: cy - ((w / 2) * Math.sin(a) + (h / 2) * Math.cos(a)),
  };
}

const EDGE = 18;
export const MAX_TILES = 48;

export type PlacementInput = {
  page: Size;
  /** The watermark at scale 1 (text width x cap height, or image width x height). */
  box: Size;
  rotation: number;
  /** Percent of the page width the long side should take. */
  size: number;
  position: WatermarkSettings["position"];
  repeat: boolean;
};

/**
 * Where to draw the watermark: centres and a scale for each copy. Single copies always fit inside the page;
 * a tiled watermark covers the page in staggered rows with a capped number of tiles.
 */
export function watermarkPlacements(input: PlacementInput): Placement[] {
  const { page, box, rotation, position, repeat } = input;
  if (!(box.w > 0) || !(box.h > 0) || !(page.w > 0) || !(page.h > 0)) return [];
  const pct = Math.min(90, Math.max(10, Number.isFinite(input.size) ? input.size : 50)) / 100;
  const long = Math.max(box.w, box.h);
  const wanted = (pct * page.w) / long;
  const unit = rotatedBounds(box.w, box.h, rotation);

  // Largest scale at which one copy's rotated box stays inside the given area.
  const fit = (areaW: number, areaH: number) => Math.min(areaW / unit.w, areaH / unit.h);

  if (repeat) {
    const maxScale = fit(page.w * 0.9, page.h * 0.9);
    const grid = (scale: number): Placement[] => {
      const bw = unit.w * scale;
      const bh = unit.h * scale;
      const gx = bw * 1.35;
      const gy = bh * 1.9;
      const out: Placement[] = [];
      let row = 0;
      for (let y = page.h + bh / 2; y > -bh / 2; y -= gy, row++) {
        const shift = row % 2 === 0 ? 0 : gx / 2;
        for (let x = -gx / 2 + shift; x < page.w + bw / 2; x += gx) {
          if (x > -bw / 2) out.push({ cx: x, cy: y, scale });
        }
      }
      return out;
    };
    // Grow the tiles until there are few enough to keep the file small.
    let scale = Math.min(wanted, maxScale);
    let tiles = grid(scale);
    for (let i = 0; i < 30 && tiles.length > MAX_TILES && scale < maxScale; i++) {
      scale = Math.min(maxScale, scale * 1.15);
      tiles = grid(scale);
    }
    return tiles.slice(0, MAX_TILES * 2);
  }

  if (position === "corners") {
    const scale = Math.min(wanted * 0.6, fit(page.w * 0.42, page.h * 0.3));
    const bw = unit.w * scale;
    const bh = unit.h * scale;
    const xs = [EDGE + bw / 2, page.w - EDGE - bw / 2];
    const ys = [EDGE + bh / 2, page.h - EDGE - bh / 2];
    return ys.flatMap((cy) => xs.map((cx) => ({ cx, cy, scale })));
  }

  const scale = Math.min(wanted, fit(page.w - 2 * EDGE, page.h - 2 * EDGE));
  const bh = unit.h * scale;
  const cx = page.w / 2;
  const lo = EDGE + bh / 2;
  const hi = page.h - EDGE - bh / 2;
  const cy = position === "top" ? hi - page.h * 0.08 : position === "bottom" ? lo + page.h * 0.08 : page.h / 2;
  return [{ cx, cy: Math.min(hi, Math.max(lo, cy)), scale }];
}
