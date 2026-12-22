import { describe, expect, it } from "vitest";
import { MAX_TILES, originForCentre, rotatedBounds, watermarkPlacements } from "../geometry";

const page = { w: 595.28, h: 841.89 };
const box = { w: 400, h: 70 };

function inside(p: { cx: number; cy: number; scale: number }, rotation: number, b = box) {
  const r = rotatedBounds(b.w * p.scale, b.h * p.scale, rotation);
  return p.cx - r.w / 2 >= -0.01 && p.cx + r.w / 2 <= page.w + 0.01 && p.cy - r.h / 2 >= -0.01 && p.cy + r.h / 2 <= page.h + 0.01;
}

describe("rotation maths", () => {
  it("bounds of a rotated box", () => {
    const r = rotatedBounds(100, 10, 90);
    expect(r.w).toBeCloseTo(10);
    expect(r.h).toBeCloseTo(100);
    expect(rotatedBounds(100, 10, 0)).toEqual({ w: 100, h: 10 });
  });
  it("origin puts the box's centre on the target for any angle", () => {
    for (const deg of [-90, -35, 0, 30, 90]) {
      const o = originForCentre(300, 400, 200, 40, deg);
      const a = (deg * Math.PI) / 180;
      const cx = o.x + (100 * Math.cos(a) - 20 * Math.sin(a));
      const cy = o.y + (100 * Math.sin(a) + 20 * Math.cos(a));
      expect(cx).toBeCloseTo(300);
      expect(cy).toBeCloseTo(400);
    }
  });
});

describe("watermarkPlacements", () => {
  const base = { page, box, rotation: 30, size: 55, repeat: false };

  it("centre: one copy at the page centre, fully inside", () => {
    const [p, ...rest] = watermarkPlacements({ ...base, position: "centre" });
    expect(rest).toHaveLength(0);
    expect(p!.cx).toBeCloseTo(page.w / 2);
    expect(p!.cy).toBeCloseTo(page.h / 2);
    expect(inside(p!, 30)).toBe(true);
  });

  it("top and bottom sit in their half and stay on the page", () => {
    const [t] = watermarkPlacements({ ...base, position: "top" });
    const [b] = watermarkPlacements({ ...base, position: "bottom" });
    expect(t!.cy).toBeGreaterThan(page.h * 0.7);
    expect(b!.cy).toBeLessThan(page.h * 0.3);
    expect(inside(t!, 30) && inside(b!, 30)).toBe(true);
  });

  it("a size too big for the page is shrunk to fit at every angle", () => {
    for (const rotation of [-90, -45, 0, 45, 90]) {
      for (const position of ["centre", "top", "bottom"] as const) {
        const [p] = watermarkPlacements({ ...base, rotation, size: 90, position });
        expect(inside(p!, rotation)).toBe(true);
      }
    }
  });

  it("corners: four non-overlapping copies inside the page", () => {
    const ps = watermarkPlacements({ ...base, position: "corners" });
    expect(ps).toHaveLength(4);
    ps.forEach((p) => expect(inside(p, 30)).toBe(true));
    expect(new Set(ps.map((p) => `${Math.round(p.cx)},${Math.round(p.cy)}`)).size).toBe(4);
  });

  it("tiles cover the page, are capped, and work for tiny sizes", () => {
    for (const size of [10, 25, 55, 90]) {
      const ps = watermarkPlacements({ ...base, position: "centre", repeat: true, size });
      expect(ps.length).toBeGreaterThan(0);
      expect(ps.length).toBeLessThanOrEqual(MAX_TILES * 2);
      if (size > 55) continue;
      // something near each quarter of the page
      for (const [qx, qy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const) {
        const near = ps.some((p) => Math.abs(p.cx - page.w * qx) < page.w * 0.4 && Math.abs(p.cy - page.h * qy) < page.h * 0.4);
        expect(near).toBe(true);
      }
    }
  });

  it("returns nothing for empty boxes and survives odd numbers", () => {
    expect(watermarkPlacements({ ...base, position: "centre", box: { w: 0, h: 10 } })).toEqual([]);
    expect(watermarkPlacements({ ...base, position: "centre", size: Number.NaN })).toHaveLength(1);
  });
});
