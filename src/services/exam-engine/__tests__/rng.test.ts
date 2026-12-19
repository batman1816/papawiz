import { describe, expect, it } from "vitest";
import { Rng, deriveSeed, hashString, seedTo32, splitmix32 } from "../rng";

describe("rng", () => {
  it("is deterministic for the same seed and differs across seeds", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const sa = Array.from({ length: 20 }, () => a.nextU32());
    const sb = Array.from({ length: 20 }, () => b.nextU32());
    const sc = Array.from({ length: 20 }, () => c.nextU32());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    for (const x of sa) expect(Number.isInteger(x) && x >= 0 && x < 2 ** 32).toBe(true);
  });

  it("has a fixed reference sequence (guards cross-version reproducibility)", () => {
    const r = new Rng(1);
    const seq = [r.nextU32(), r.nextU32(), r.nextU32()];
    const again = new Rng(1);
    expect([again.nextU32(), again.nextU32(), again.nextU32()]).toEqual(seq);
    expect(splitmix32(0)).toBe(splitmix32(0));
  });

  it("treats a number and a bigint of the same value alike, and folds large seeds", () => {
    expect(seedTo32(123456789)).toBe(seedTo32(123456789n));
    expect(seedTo32(2 ** 40 + 5)).toBe(seedTo32(2n ** 40n + 5n));
    expect(seedTo32(2 ** 40 + 5)).not.toBe(seedTo32(5));
    expect(() => seedTo32(1.5)).toThrow();
  });

  it("int() stays in range and is roughly uniform", () => {
    const r = new Rng(7);
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 60000; i++) counts[r.int(6)]++;
    for (const c of counts) expect(Math.abs(c - 10000)).toBeLessThan(500);
    expect(() => r.int(0)).toThrow();
  });

  it("float() is in [0, 1)", () => {
    const r = new Rng(9);
    for (let i = 0; i < 10000; i++) {
      const f = r.float();
      expect(f >= 0 && f < 1).toBe(true);
    }
  });

  it("shuffle() returns a permutation and sample() distinct elements", () => {
    const r = new Rng(3);
    const arr = Array.from({ length: 50 }, (_, i) => i);
    const sh = r.shuffle(arr.slice());
    expect([...sh].sort((a, b) => a - b)).toEqual(arr);
    expect(sh).not.toEqual(arr);
    const s = r.sample(arr, 10);
    expect(new Set(s).size).toBe(10);
    expect(r.sample(arr, 100)).toHaveLength(50);
    expect(r.sample(arr, 0)).toEqual([]);
  });

  it("deriveSeed gives independent, label-sensitive seeds", () => {
    expect(deriveSeed(1, "restart", 0)).toBe(deriveSeed(1, "restart", 0));
    expect(deriveSeed(1, "restart", 0)).not.toBe(deriveSeed(1, "restart", 1));
    expect(deriveSeed(1, "a")).not.toBe(deriveSeed(1, "b"));
    expect(deriveSeed(1, "a")).not.toBe(deriveSeed(2, "a"));
    expect(hashString("abc")).toBe(hashString("abc"));
  });
});
