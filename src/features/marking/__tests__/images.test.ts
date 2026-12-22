import { describe, expect, it } from "vitest";
import { MAX_SIDE, TARGET_BYTES, checkFile, fitWithin, fitsStorage, nextShrink, rotatedSize } from "../images";

describe("fitWithin", () => {
  it("keeps small photos as they are", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600, scale: 1 });
    expect(fitWithin(1600, 900)).toEqual({ width: 1600, height: 900, scale: 1 });
  });
  it("scales the longest side down to 1600 and keeps the ratio", () => {
    expect(fitWithin(4000, 3000)).toMatchObject({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toMatchObject({ width: 1200, height: 1600 });
    const f = fitWithin(4032, 3024);
    expect(Math.max(f.width, f.height)).toBe(MAX_SIDE);
    expect(Math.abs(f.width / f.height - 4032 / 3024)).toBeLessThan(0.01);
  });
  it("never returns 0 and survives odd input", () => {
    expect(fitWithin(100000, 3)).toMatchObject({ width: 1600, height: 1 });
    expect(fitWithin(0, 0)).toMatchObject({ width: 1, height: 1 });
  });
});

describe("rotation", () => {
  it("swaps the sides on a quarter turn", () => {
    expect(rotatedSize(400, 300, 90)).toEqual({ width: 300, height: 400 });
    expect(rotatedSize(400, 300, 270)).toEqual({ width: 300, height: 400 });
    expect(rotatedSize(400, 300, 180)).toEqual({ width: 400, height: 300 });
    expect(rotatedSize(400, 300, 0)).toEqual({ width: 400, height: 300 });
  });
});

describe("nextShrink", () => {
  it("stops once the picture is about 300 KB", () => {
    expect(nextShrink({ quality: 0.82, scale: 1 }, TARGET_BYTES, 1600)).toBeNull();
    expect(nextShrink({ quality: 0.82, scale: 1 }, 120_000, 1600)).toBeNull();
  });
  it("lowers quality first, then size, and always ends", () => {
    let s = { quality: 0.82, scale: 1 };
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      const n = nextShrink(s, 900_000, Math.round(1600 * s.scale));
      if (!n) break;
      seen.push(n.quality);
      s = n;
    }
    expect(seen.slice(0, 4)).toEqual([0.74, 0.66, 0.58, 0.5]);
    expect(seen[4]).toBe(0.7);
    expect(s.scale).toBeLessThan(1);
    expect(seen.length).toBeLessThan(40);
  });
});

describe("limits", () => {
  it("the storage limit is 1.5 MB per file", () => {
    expect(fitsStorage(1_572_864)).toBe(true);
    expect(fitsStorage(1_572_865)).toBe(false);
    expect(fitsStorage(0)).toBe(false);
  });
  it("refuses things that are not photos", () => {
    expect(checkFile({ type: "application/pdf", size: 10 })).toMatch(/isn't a photo/);
    expect(checkFile({ type: "image/jpeg", size: 50 * 1024 * 1024 })).toMatch(/huge/);
    expect(checkFile({ type: "image/heic", size: 1000 })).toBeNull();
  });
});
