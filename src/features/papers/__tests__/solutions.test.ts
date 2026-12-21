import { describe, expect, it, vi } from "vitest";
import { percentDone, progressLabel, runGeneration, skippedLabel, solvable, type SolutionsProgress } from "../solutions";

const P = (o: Partial<SolutionsProgress> = {}): SolutionsProgress => ({ state: "working", total: 20, have: 0, skippedFigure: 4, failed: 0, remaining: 16, creditsLeft: 50, ...o });

describe("labels", () => {
  it("counts only questions the AI can solve", () => {
    expect(solvable(P())).toBe(16);
    expect(progressLabel(P({ have: 6 }))).toBe("6 of 16 done");
    expect(percentDone(P({ have: 8 }))).toBe(50);
    expect(percentDone(P({ total: 4, skippedFigure: 4 }))).toBe(0);
  });
  it("says plainly that diagram questions are skipped", () => {
    expect(skippedLabel(1)).toContain("1 question has a diagram");
    expect(skippedLabel(3)).toContain("3 questions have a diagram");
  });
});

describe("runGeneration", () => {
  it("calls again while working, stops at done, reports every step", async () => {
    const replies = [P({ have: 6, remaining: 10 }), P({ have: 12, remaining: 4 }), P({ state: "done", have: 16, remaining: 0 })];
    const generate = vi.fn(async () => replies.shift()!);
    const seen: number[] = [];
    const r = await runGeneration({ generate, onProgress: (p) => seen.push(p.have), isCancelled: () => false });
    expect(generate).toHaveBeenCalledTimes(3);
    expect(seen).toEqual([6, 12, 16]);
    expect(r).toMatchObject({ cancelled: false, last: { state: "done" } });
  });

  it("does not loop on terminal states (out of credits, error, not premium)", async () => {
    for (const state of ["out_of_credits", "error", "not_premium", "not_configured"] as const) {
      const generate = vi.fn(async () => P({ state }));
      await runGeneration({ generate, onProgress: () => {}, isCancelled: () => false });
      expect(generate).toHaveBeenCalledTimes(1);
    }
  });

  it("checks for cancel between calls, so one batch always finishes", async () => {
    let n = 0;
    const generate = vi.fn(async () => P({ have: ++n * 6 }));
    let cancel = false;
    const r = await runGeneration({ generate, onProgress: (p) => { if (p.have >= 12) cancel = true; }, isCancelled: () => cancel });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(r.cancelled).toBe(true);
  });

  it("turns a thrown action into an error state and keeps the last counts", async () => {
    const generate = vi.fn().mockResolvedValueOnce(P({ have: 6 })).mockRejectedValueOnce(new Error("boom"));
    const r = await runGeneration({ generate, onProgress: () => {}, isCancelled: () => false });
    expect(r.last).toMatchObject({ state: "error", have: 6 });
    expect(r.last!.message).toMatch(/server/);
  });

  it("gives up when the server keeps saying working without progress", async () => {
    const generate = vi.fn(async () => P({ have: 6 }));
    const r = await runGeneration({ generate, onProgress: () => {}, isCancelled: () => false });
    expect(generate.mock.calls.length).toBeLessThanOrEqual(5);
    expect(r.last!.state).toBe("error");
  });
});
