import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepSchemePage, schemePage } from "../remembered";
import { clampSplit, HALF, parseSplit, splitLimits } from "../split";

describe("the line between the paper and the mark scheme", () => {
  it("leaves each side at least 320px", () => {
    for (const width of [768, 1100, 1440]) {
      const room = width - 12;
      expect(clampSplit(0, width) * room).toBeCloseTo(320);
      expect((1 - clampSplit(1, width)) * room).toBeCloseTo(320);
      expect(clampSplit(HALF, width)).toBe(HALF);
    }
  });

  it("stays in the middle when there is no room to move it", () => {
    expect(splitLimits(500)).toEqual({ min: HALF, max: HALF });
    expect(clampSplit(0.9, 0)).toBe(HALF);
  });

  it("reads what was saved, and falls back to half", () => {
    expect(parseSplit("0.6250")).toBe(0.625);
    for (const bad of [null, "", "abc", "0", "1", "-2", "7", "NaN"]) expect(parseSplit(bad)).toBe(HALF);
  });
});

describe("the remembered mark scheme page", () => {
  let saved: Map<string, string>;
  beforeEach(() => {
    saved = new Map();
    vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is kept for each mark scheme", () => {
    keepSchemePage("a", 5);
    keepSchemePage("b", 2);
    keepSchemePage("a", 7);
    expect([schemePage("a"), schemePage("b"), schemePage("new")]).toEqual([7, 2, 1]);
  });

  it("forgets the oldest after 100", () => {
    for (let i = 0; i < 105; i++) keepSchemePage(`id-${i}`, 3);
    expect([schemePage("id-4"), schemePage("id-5"), schemePage("id-104")]).toEqual([1, 3, 3]);
  });

  it("starts at page 1 when the saved text is broken or storage is blocked", () => {
    for (const text of ["{", "null", "[3]", '{"a":"x"}', '{"a":-1}', '{"a":1.5}']) {
      saved.set("papawiz.viewer.scheme-pages", text);
      expect(schemePage("a")).toBe(1);
    }
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    keepSchemePage("a", 4);
    expect(schemePage("a")).toBe(1);
  });
});
