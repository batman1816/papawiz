import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, fitWithin, imageInfo, isEmbeddable } from "../images";

function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(40);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return b;
}
function jpeg(w: number, h: number): Uint8Array {
  // SOI, APP0 (len 16), SOF0
  const b = new Uint8Array(2 + 18 + 19);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
  const o = 20;
  b.set([0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3], o);
  return b;
}

describe("imageInfo", () => {
  it("reads png and jpeg sizes", () => {
    expect(imageInfo(png(300, 120))).toEqual({ type: "png", width: 300, height: 120 });
    expect(imageInfo(jpeg(640, 480))).toEqual({ type: "jpeg", width: 640, height: 480 });
  });
  it("rejects webp, junk, empty and truncated data", () => {
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(imageInfo(webp)).toBeNull();
    expect(imageInfo(new Uint8Array(0))).toBeNull();
    expect(imageInfo(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
    expect(imageInfo(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
  it("embeddable: size and pixel caps", () => {
    expect(isEmbeddable(png(800, 600))).toBe(true);
    expect(isEmbeddable(png(20000, 20000))).toBe(false);
    expect(isEmbeddable(png(4000, 4000))).toBe(false); // 16M pixels
    expect(isEmbeddable(png(0, 10))).toBe(false);
    expect(isEmbeddable(new Uint8Array(MAX_IMAGE_BYTES + 1))).toBe(false);
  });
});

describe("fitWithin", () => {
  it("shrinks, keeps shape, never enlarges", () => {
    expect(fitWithin(2000, 1000, 800)).toEqual({ width: 800, height: 400 });
    expect(fitWithin(100, 50, 800)).toEqual({ width: 100, height: 50 });
    expect(fitWithin(0, 5, 800)).toEqual({ width: 1, height: 1 });
  });
});
