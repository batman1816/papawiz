import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const ENV = ["AI_API_KEY", "AI_BASE_URL", "AI_MODEL"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("getProvider", () => {
  it("is null without AI_API_KEY (the feature then says not configured)", async () => {
    const { getProvider, aiEnvStatus } = await import("../index");
    expect(getProvider({ model: "x" })).toBeNull();
    expect(aiEnvStatus().keySet).toBe(false);
    process.env.AI_API_KEY = "   ";
    expect(getProvider()).toBeNull();
  });

  it("uses the saved model, falling back to AI_MODEL", async () => {
    const { getProvider, aiEnvStatus } = await import("../index");
    process.env.AI_API_KEY = "k";
    expect(getProvider()?.model).toBeNull();
    process.env.AI_MODEL = "env-model";
    expect(getProvider()?.model).toBe("env-model");
    expect(getProvider({ model: "saved-model" })?.model).toBe("saved-model");
    expect(getProvider({ model: "" })?.model).toBe("env-model");
    const s = aiEnvStatus();
    expect(s).toEqual({ keySet: true, baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", envModel: "env-model", backupModel: null });
    expect(JSON.stringify(s)).not.toContain('"k"'); // never the key itself
  });
});
