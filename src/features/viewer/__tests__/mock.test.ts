import { describe, expect, it } from "vitest";
import { clockText, drifted, lengthText, serverNow, timeUsed, toMock, type MockRow } from "../mock";

const row: MockRow = { id: "m", paper_key: "0625|2023|May/Jun|4|2", started_at: "2026-12-26T10:00:00+00:00", minutes: 75, total_marks: 80, ended_at: null, end_reason: null, mark: null, now: "2026-12-26T10:15:00.500+00:00" };

describe("a mock", () => {
  it("ends its length after the saved start, whatever the time is now", () => {
    const mock = toMock(row);
    expect(mock.end - mock.start).toBe(75 * 60_000);
    expect(mock.end - mock.now).toBe(60 * 60_000 - 500);
    expect(toMock({ ...row, now: undefined }, 123).now).toBe(123);
  });

  it("says how long it took", () => {
    const used = (seconds: number) => timeUsed({ start: 0, end: 75 * 60_000, ended: seconds * 1000 });
    expect([used(38), used(60), used(725), used(3600), used(4359)]).toEqual(["38s", "1m", "12m 5s", "1h", "1h 12m"]);
    expect(timeUsed({ start: 0, end: 75 * 60_000, ended: null })).toBe("1h 15m");
  });
});

describe("the clock", () => {
  const sync = { server: 1_000_000, date: 500_000, perf: 0 };
  it("runs on both clocks of the device", () => {
    expect(serverNow(sync, 501_000, 1000)).toBe(1_001_000);
    expect(drifted(sync, 501_000, 1000)).toBe(false);
  });
  it("counts the time a laptop slept", () => {
    expect(serverNow(sync, 500_000 + 600_000, 1000)).toBe(1_600_000);
    expect(drifted(sync, 500_000 + 600_000, 1000)).toBe(true);
  });
  it("gives nobody extra time for turning the clock back", () => {
    expect(serverNow(sync, 500_000 - 3_600_000, 60_000)).toBe(1_060_000);
    expect(drifted(sync, 500_000 - 3_600_000, 60_000)).toBe(true);
  });
  it("is written like a clock", () => {
    expect([clockText(8999), clockText(3600), clockText(599), clockText(5), clockText(-3)]).toEqual(["2:29:59", "1:00:00", "09:59", "00:05", "00:00"]);
    expect([lengthText(150), lengthText(45), lengthText(60)]).toEqual(["2h 30m", "45m", "1h"]);
  });
});
