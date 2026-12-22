import { describe, expect, it, vi } from "vitest";
import { withBackup } from "../fallback";
import { AiError, type AiProvider } from "../types";

const make = (model: string | null, complete: AiProvider["complete"]): AiProvider => ({ name: "t", model, complete, listModels: async () => [] });
const answer = (model: string) => ({ text: "{}", inputTokens: 1, outputTokens: 1, model });
const req = { system: "s", user: "u", maxTokens: 10 };

describe("withBackup", () => {
  it("uses the main provider when it works", async () => {
    const backup = vi.fn(async () => answer("b"));
    expect((await withBackup(make("a", async () => answer("a")), make("b", backup)).complete(req)).model).toBe("a");
    expect(backup).not.toHaveBeenCalled();
  });
  it.each(["rate_limited", "upstream", "timeout"] as const)("switches on %s", async (kind) => {
    const p = withBackup(make("a", async () => { throw new AiError(kind, "x"); }), make("b", async () => answer("b")));
    expect((await p.complete(req)).model).toBe("b");
  });
  it("does not hide a bad answer, and reports the main problem when both fail", async () => {
    const bad = withBackup(make("a", async () => { throw new AiError("bad_output", "x"); }), make("b", async () => answer("b")));
    await expect(bad.complete(req)).rejects.toMatchObject({ kind: "bad_output" });
    const both = withBackup(make("a", async () => { throw new AiError("rate_limited", "x"); }), make("b", async () => { throw new AiError("upstream", "y"); }));
    await expect(both.complete(req)).rejects.toMatchObject({ kind: "rate_limited" });
  });
});
