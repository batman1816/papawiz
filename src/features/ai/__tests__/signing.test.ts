import { describe, expect, it } from "vitest";
import { MY_DAY_USED_UP, signSolution, toStoreError } from "../store";

const c = { v: 1 as const, steps: [{ part: "a", text: "x = 3" }], final: [{ part: null, text: "3" }] };

describe("signed solutions", () => {
  it("covers the text, the question and the request", () => {
    const sig = signSolution("s".repeat(32), "q", "sol-1", "r", c);
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(signSolution("s".repeat(32), "q2", "sol-1", "r", c)).not.toBe(sig);
    expect(signSolution("s".repeat(32), "q", "sol-1", "r2", c)).not.toBe(sig);
    expect(signSolution("s".repeat(32), "q", "sol-1", "r", { ...c, final: [{ part: null, text: "4" }] })).not.toBe(sig);
  });
});

describe("daily share", () => {
  it("tells a person's daily limit from the monthly one", () => {
    expect(toStoreError({ code: "53400", message: "x", hint: "daily" }).code).toBe(MY_DAY_USED_UP);
    expect(toStoreError({ code: "53400", message: "x" }).code).toBe("53400");
  });
});
