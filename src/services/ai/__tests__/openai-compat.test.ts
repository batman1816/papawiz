import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_URL, createOpenAiCompatProvider, freeStandIns, parseRetryAfter } from "../openai-compat";
import { AiError } from "../types";

const KEY = "sk-test-secret-key-123";

const ok = (content: string, extra: object = {}) =>
  new Response(JSON.stringify({ model: "gem-x", choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 11, completion_tokens: 7 }, ...extra }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
const status = (code: number, headers: Record<string, string> = {}, body: unknown = { error: { message: "nope" } }) =>
  new Response(JSON.stringify(body), { status: code, headers });

let fetchMock: ReturnType<typeof vi.fn>;
let sleep: ReturnType<typeof vi.fn>;

function provider(extra: object = {}) {
  return createOpenAiCompatProvider({ apiKey: KEY, model: "gem-x", sleep: sleep as unknown as (ms: number) => Promise<void>, ...extra });
}
const req = { system: "sys", user: "usr", maxTokens: 100, json: true } as const;

beforeEach(() => {
  fetchMock = vi.fn();
  sleep = vi.fn(async () => undefined);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("complete", () => {
  it("sends an OpenAI-style request and reads text and token counts", async () => {
    fetchMock.mockResolvedValueOnce(ok('{"a":1}'));
    const r = await provider().complete(req);
    expect(r).toEqual({ text: '{"a":1}', inputTokens: 11, outputTokens: 7, model: "gem-x" });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${DEFAULT_BASE_URL}/chat/completions`);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body);
    expect(body.model).toBe("gem-x");
    expect(body.max_tokens).toBe(100);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "usr" },
    ]);
    expect(init.body).not.toContain(KEY); // the key is only in the header
  });

  it("leaves out response_format when json is off, and uses a custom base url without a trailing slash", async () => {
    fetchMock.mockResolvedValueOnce(ok("hello"));
    await provider({ baseUrl: "https://example.test/v1/" }).complete({ ...req, json: false });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect(JSON.parse(init.body).response_format).toBeUndefined();
  });

  it("passes JSON in code fences through untouched (parsing is the caller's job)", async () => {
    fetchMock.mockResolvedValueOnce(ok('```json\n{"a":1}\n```'));
    expect((await provider().complete(req)).text).toBe('```json\n{"a":1}\n```');
  });

  it("accepts content sent as a list of parts", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: [{ text: "ab" }, { text: "cd" }] } }] })));
    const r = await provider().complete(req);
    expect(r.text).toBe("abcd");
    expect(r.model).toBe("gem-x"); // falls back to the requested model
    expect(r.inputTokens).toBe(0);
  });

  it("retries a 429, waits as long as Retry-After says, then succeeds", async () => {
    fetchMock.mockResolvedValueOnce(status(429, { "retry-after": "3" })).mockResolvedValueOnce(ok("fine"));
    const r = await provider().complete(req);
    expect(r.text).toBe("fine");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it("caps Retry-After at 20 seconds", async () => {
    fetchMock.mockResolvedValueOnce(status(429, { "retry-after": "600" })).mockResolvedValueOnce(ok("fine"));
    await provider().complete(req);
    expect(sleep).toHaveBeenCalledWith(20_000);
  });

  it("backs off 1 s then 2 s on 500s without Retry-After, and gives up after two retries", async () => {
    fetchMock.mockImplementation(async () => status(503, {}, { error: { message: "overloaded" } }));
    const err = await provider().complete(req).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe("upstream");
    expect(err.status).toBe(503);
    expect(err.message).toContain("overloaded");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000]);
  });

  it("reports rate_limited when 429 keeps coming", async () => {
    fetchMock.mockImplementation(async () => status(429));
    const err = await provider().complete(req).catch((e) => e);
    expect(err.kind).toBe("rate_limited");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry a 400/401 and says the key was refused", async () => {
    fetchMock.mockResolvedValueOnce(status(401, {}, { error: { message: "API key not valid" } }));
    const err = await provider().complete(req).catch((e) => e);
    expect(err.kind).toBe("upstream");
    expect(err.message).toContain("refused the key");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("times out", async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    );
    const err = await provider({ timeoutMs: 20 }).complete(req).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe("timeout");
    expect(fetchMock).toHaveBeenCalledTimes(1); // a timeout is not retried
  });

  it("honours a per-call timeout", async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    );
    const err = await provider({ timeoutMs: 60_000 }).complete({ ...req, timeoutMs: 15 }).catch((e) => e);
    expect(err.kind).toBe("timeout");
  });

  it("maps a network failure to upstream", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const err = await provider().complete(req).catch((e) => e);
    expect(err.kind).toBe("upstream");
  });

  it("flags empty answers and non-JSON bodies as bad_output", async () => {
    fetchMock.mockResolvedValueOnce(ok("   "));
    expect((await provider().complete(req).catch((e) => e)).kind).toBe("bad_output");
    fetchMock.mockResolvedValueOnce(new Response("<html>oops</html>", { status: 200 }));
    expect((await provider().complete(req).catch((e) => e)).kind).toBe("bad_output");
  });

  it("is not_configured without a model, and never calls the network", async () => {
    const err = await createOpenAiCompatProvider({ apiKey: KEY }).complete(req).catch((e) => e);
    expect(err.kind).toBe("not_configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never leaks the key or the prompt in an error message", async () => {
    fetchMock.mockImplementation(async () => status(500, {}, { error: { message: "boom" } }));
    const err = await provider().complete({ ...req, user: "SECRET QUESTION TEXT" }).catch((e) => e);
    expect(err.message).not.toContain(KEY);
    expect(err.message).not.toContain("SECRET QUESTION TEXT");
  });
});

describe("listModels", () => {
  it("reads OpenAI-style and Google-style lists, strips models/ and sorts", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "models/gemini-b" }, { id: "gemini-a" }, { id: "gemini-a" }, { nope: 1 }] })));
    const m = await provider().listModels();
    expect(m).toEqual(["gemini-a", "gemini-b"]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${DEFAULT_BASE_URL}/models`);
    expect(init.method).toBe("GET");
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
  });

  it("works without a chosen model", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "m1" }] })));
    expect(await createOpenAiCompatProvider({ apiKey: KEY }).listModels()).toEqual(["m1"]);
  });

  it("fails clearly on a bad key", async () => {
    fetchMock.mockResolvedValueOnce(status(403));
    expect((await provider().listModels().catch((e) => e)).message).toContain("refused the key");
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds and dates", () => {
    expect(parseRetryAfter("2")).toBe(2000);
    expect(parseRetryAfter("1.5")).toBe(1500);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(parseRetryAfter("soon")).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });
});

describe("thinking models", () => {
  const emptyLength = () =>
    new Response(JSON.stringify({ model: "gem-x", choices: [{ message: { content: "" }, finish_reason: "length" }] }), { status: 200 });

  it("asks Google's endpoint for low reasoning effort by default", async () => {
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider().complete(req);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).reasoning_effort).toBe("low");
  });

  it("sends no reasoning_effort to other providers unless asked", async () => {
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider({ baseUrl: "https://api.example.com/v1" }).complete(req);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).not.toHaveProperty("reasoning_effort");
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider({ baseUrl: "https://api.example.com/v1", reasoningEffort: "medium" }).complete(req);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).reasoning_effort).toBe("medium");
  });

  it("can be switched off", async () => {
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider({ reasoningEffort: "off" }).complete(req);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).not.toHaveProperty("reasoning_effort");
  });

  it("gives the model more room once when it spent everything thinking", async () => {
    fetchMock.mockResolvedValueOnce(emptyLength()).mockResolvedValueOnce(ok('{"a":1}'));
    const r = await provider().complete(req);
    expect(r.text).toBe('{"a":1}');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).max_tokens).toBe(100);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).max_tokens).toBe(400);
  });

  it("still reports an empty answer after the extra room", async () => {
    fetchMock.mockImplementation(async () => emptyLength());
    await expect(provider().complete({ ...req, maxTokens: 12_000 })).rejects.toMatchObject({ kind: "bad_output" });
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it("retries without reasoning_effort when the model refuses it", async () => {
    fetchMock
      .mockResolvedValueOnce(status(400, {}, { error: { message: "reasoning_effort is not supported" } }))
      .mockResolvedValueOnce(ok("{}"));
    await provider().complete(req);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toHaveProperty("reasoning_effort");
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).not.toHaveProperty("reasoning_effort");
  });
});

describe("pictures", () => {
  it("sends images after the text", async () => {
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider().complete({ ...req, images: ["data:image/jpeg;base64,AA"] });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).messages[1].content).toEqual([
      { type: "text", text: "usr" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,AA" } },
    ]);
  });
});

describe("OpenRouter", () => {
  it("switches thinking off in OpenRouter's own format, unless asked otherwise", async () => {
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider({ baseUrl: "https://openrouter.ai/api/v1" }).complete(req);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body);
    expect(body.reasoning).toEqual({ enabled: false });
    expect(body).not.toHaveProperty("reasoning_effort");
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider({ baseUrl: "https://openrouter.ai/api/v1", reasoningEffort: "low" }).complete(req);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).reasoning).toEqual({ effort: "low" });
  });
});

describe("free stand-ins", () => {
  it("only ever lists free models, and only for a free model", () => {
    for (const images of [true, false]) {
      const list = freeStandIns("nvidia/nemotron-3.5-super-vl:free", images);
      expect(list[0]).toBe("nvidia/nemotron-3.5-super-vl:free");
      expect(list).toHaveLength(3);
      expect(list.every((m) => m.endsWith(":free"))).toBe(true);
    }
    expect(freeStandIns("anthropic/claude-fable-5.2", false)).toEqual([]);
  });
  it("sends them to OpenRouter only", async () => {
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider({ baseUrl: "https://openrouter.ai/api/v1", model: "z-ai/glm-5.3:free" }).complete(req);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).models[0]).toBe("z-ai/glm-5.3:free");
    fetchMock.mockResolvedValueOnce(ok("{}"));
    await provider().complete(req);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).not.toHaveProperty("models");
  });
  it("starts every retry with another free model and says who failed", async () => {
    const busy = () => new Response(JSON.stringify({ error: { message: "Provider returned error", metadata: { provider_name: "Nvidia", raw: '{"error":{"message":"Worker is overloaded"}}' } } }), { status: 503 });
    fetchMock.mockImplementation(async () => busy());
    const p = provider({ baseUrl: "https://openrouter.ai/api/v1", model: "google/gemma-4-31b-it:free" });
    await expect(p.complete({ ...req, images: ["data:image/jpeg;base64,AA"] })).rejects.toThrow(/Nvidia: Worker is overloaded/);
    const sent = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body));
    expect(new Set(sent.map((b) => b.model)).size).toBe(3);
    expect(sent.every((b) => b.models[0] === b.model && b.models.every((m: string) => m.endsWith(":free")))).toBe(true);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([3000, 12000]);
  });
});
