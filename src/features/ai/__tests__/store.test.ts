import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { StoreError, supabaseStore } from "../store";

/** A fake client that records rpc calls and answers from a table of canned replies. */
function fakeClient(replies: Record<string, { data?: unknown; error?: { code?: string; message?: string } }>) {
  const rpc = vi.fn(async (name: string) => ({ data: null, error: null, ...(replies[name] ?? {}) }));
  const limit = vi.fn(async () => ({ data: [{ id: "s1" }], error: null }));
  const from = vi.fn(() => ({ select: () => ({ eq: () => ({ limit }) }) }));
  return { client: { rpc, from } as unknown as SupabaseClient, rpc, from };
}

describe("supabaseStore", () => {
  it("reads the paper status RPC", async () => {
    const { client, rpc } = fakeClient({
      ai_paper_solution_status: { data: { items: [{ question_id: "q", position: 1, has_solution: false, has_figure: true, gave_up: false }], credits_left: 7 } },
    });
    const s = await supabaseStore(client).paperStatus("p");
    expect(rpc).toHaveBeenCalledWith("ai_paper_solution_status", { p_paper: "p" });
    expect(s).toEqual({ creditsLeft: 7, items: [{ questionId: "q", position: 1, hasSolution: false, hasFigure: true, gaveUp: false }] });
  });

  it("turns database errors into StoreError with the SQLSTATE", async () => {
    const { client } = fakeClient({ ai_begin_request: { error: { code: "53400", message: "out of credits" } } });
    const err = await supabaseStore(client).beginRequest("q", {}).catch((e) => e);
    expect(err).toBeInstanceOf(StoreError);
    expect(err.code).toBe("53400");
  });

  it("calls begin / finish / save with the documented argument names", async () => {
    const { client, rpc } = fakeClient({ ai_begin_request: { data: { request_id: "r1", credits_left: 3 } } });
    const store = supabaseStore(client);
    expect(await store.beginRequest("q", { paper: "p" })).toEqual({ requestId: "r1", creditsLeft: 3 });
    expect(rpc).toHaveBeenCalledWith("ai_begin_request", { p_source: "q", p_kind: "solution", p_options: { paper: "p" } });
    await store.finishRequest({ requestId: "r1", ok: false, provider: "x", model: "m", inputTokens: 1, outputTokens: 2, latencyMs: 3, error: "bad_output: no" });
    expect(rpc).toHaveBeenCalledWith("ai_finish_request", { p_request: "r1", p_ok: false, p_provider: "x", p_model: "m", p_input: 1, p_output: 2, p_latency: 3, p_error: "bad_output: no" });
    const content = { v: 1 as const, steps: [{ part: null, text: "a" }], final: [{ part: null, text: "b" }] };
    await store.saveSolution("q", "sol-1", content, "r1");
    expect(rpc).toHaveBeenCalledWith("ai_save_solution", { p_question: "q", p_prompt_version: "sol-1", p_content: content, p_request: "r1" });
  });

  it("reads the active model and the cache", async () => {
    const { client } = fakeClient({ ai_active_config: { data: { provider: "openai-compatible", model: " gem-2 " } } });
    const store = supabaseStore(client);
    expect(await store.activeModel()).toBe("gem-2");
    expect(await store.isCached("q")).toBe(true);
    expect(await supabaseStore(fakeClient({ ai_active_config: { data: null } }).client).activeModel()).toBeNull();
  });
});
