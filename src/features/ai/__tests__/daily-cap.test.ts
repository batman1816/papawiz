import { describe, expect, it } from "vitest";
import { callsUsed, parseDailyCap, readDailyCap } from "../daily-cap";

describe("parseDailyCap", () => {
  it("accepts 0 to 5000", () => {
    expect(parseDailyCap("0")).toEqual({ ok: true, value: 0 });
    expect(parseDailyCap(" 45 ")).toEqual({ ok: true, value: 45 });
    expect(parseDailyCap("5000")).toEqual({ ok: true, value: 5000 });
  });
  it("refuses everything else", () => {
    for (const bad of ["5001", "-1", "4.5", "abc", "", "  ", "1e3", "99999", null, 12]) {
      expect(parseDailyCap(bad).ok, String(bad)).toBe(false);
    }
  });
});

describe("readDailyCap", () => {
  it("reads json numbers and numeric strings", () => {
    expect(readDailyCap(45)).toBe(45);
    expect(readDailyCap("60")).toBe(60);
    expect(readDailyCap(null)).toBeNull();
    expect(readDailyCap({})).toBeNull();
  });
});

describe("callsUsed", () => {
  it("weighs a solution as 1 and anything else as 2", () => {
    expect(callsUsed(["solution", "solution", "generate", "grade", null])).toBe(1 + 1 + 2 + 2 + 2);
    expect(callsUsed([])).toBe(0);
  });
});
