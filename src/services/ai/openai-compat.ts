import { AiError, type AiCompletion, type AiProvider, type AiRequest } from "./types";

/** Google AI Studio's OpenAI-compatible endpoint: the default because it has a free tier. */
export const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
export const DEFAULT_TIMEOUT_MS = 60_000;
export const MAX_RETRIES = 2;
/** Longest we wait because a provider asked us to (Retry-After). */
export const MAX_RETRY_WAIT_MS = 20_000;
const BACKOFF_MS = [1_000, 2_000];

export type OpenAiCompatOptions = {
  apiKey: string;
  baseUrl?: string;
  model?: string | null;
  timeoutMs?: number;
  /** Test hook: how to wait between retries. */
  sleep?: (ms: number) => Promise<void>;
};

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function normaliseBaseUrl(url: string | undefined | null): string {
  const u = (url ?? "").trim().replace(/\/+$/, "");
  return u || DEFAULT_BASE_URL;
}

/** Retry-After as milliseconds: a number of seconds or an HTTP date. Null when absent or unreadable. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const v = value.trim();
  if (/^\d+(\.\d+)?$/.test(v)) return Math.round(Number(v) * 1000);
  const at = Date.parse(v);
  return Number.isNaN(at) ? null : Math.max(at - now, 0);
}

type ChatBody = {
  choices?: Array<{ message?: { content?: unknown }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  model?: string;
  error?: { message?: string } | string;
};

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  // Some providers send content as a list of parts.
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
      .join("");
  }
  return "";
}

type Reply = { status: number; ok: boolean; retryAfter: string | null; text: string };

/** A short, safe description of a provider error body: never the prompt, never longer than 200 chars. */
function errorDetail(reply: Reply): string {
  try {
    const body = JSON.parse(reply.text) as ChatBody | ChatBody[];
    const first = Array.isArray(body) ? body[0] : body;
    const e = first?.error;
    const msg = typeof e === "string" ? e : e?.message;
    return typeof msg === "string" ? msg.replace(/\s+/g, " ").slice(0, 200) : "";
  } catch {
    return "";
  }
}

function parseJson<T>(text: string, what: string): T {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new AiError("bad_output", `the AI provider sent ${what} that is not JSON`);
  }
  if (typeof v !== "object" || v === null) throw new AiError("bad_output", `the AI provider sent ${what} in a shape we do not know`);
  return v as T;
}

export function createOpenAiCompatProvider(opts: OpenAiCompatOptions): AiProvider {
  const baseUrl = normaliseBaseUrl(opts.baseUrl);
  const model = opts.model?.trim() || null;
  const defaultTimeout = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sleep = opts.sleep ?? realSleep;

  /** One request; the timeout covers the headers and the whole body. The key only ever goes in the Authorization header. */
  async function send(path: string, init: { method: "GET" | "POST"; body?: string }, timeoutMs: number): Promise<Reply> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${opts.apiKey}`,
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
        body: init.body,
        signal: controller.signal,
        cache: "no-store",
      });
      const text = await res.text();
      return { status: res.status, ok: res.ok, retryAfter: res.headers.get("retry-after"), text };
    } catch (e) {
      if (controller.signal.aborted) throw new AiError("timeout", `the AI provider did not answer within ${Math.round(timeoutMs / 1000)} s`);
      // A network error never contains the key (it is only in a header), but keep the message short anyway.
      throw new AiError("upstream", `could not reach the AI provider (${e instanceof Error ? e.name : "network error"})`);
    } finally {
      clearTimeout(timer);
    }
  }

  /** send() with up to MAX_RETRIES retries on 429 and 5xx. */
  async function sendWithRetry(path: string, init: { method: "GET" | "POST"; body?: string }, timeoutMs: number): Promise<Reply> {
    for (let attempt = 0; ; attempt++) {
      const reply = await send(path, init, timeoutMs);
      const retryable = reply.status === 429 || reply.status >= 500;
      if (!retryable) return reply;
      if (attempt >= MAX_RETRIES) {
        const detail = errorDetail(reply);
        throw new AiError(
          reply.status === 429 ? "rate_limited" : "upstream",
          reply.status === 429
            ? `the AI provider is rate limiting us (HTTP 429)${detail ? `: ${detail}` : ""}`
            : `the AI provider failed (HTTP ${reply.status})${detail ? `: ${detail}` : ""}`,
          reply.status,
        );
      }
      await sleep(Math.min(parseRetryAfter(reply.retryAfter) ?? BACKOFF_MS[attempt] ?? 2_000, MAX_RETRY_WAIT_MS));
    }
  }

  function failFromStatus(reply: Reply): never {
    const detail = errorDetail(reply);
    const what = reply.status === 401 || reply.status === 403 ? "refused the key" : `rejected the request (HTTP ${reply.status})`;
    throw new AiError("upstream", `the AI provider ${what}${detail ? `: ${detail}` : ""}`, reply.status);
  }

  return {
    name: "openai-compatible",
    model,

    async complete(req: AiRequest): Promise<AiCompletion> {
      if (!model) throw new AiError("not_configured", "no AI model is chosen (set one on /admin/ai or set AI_MODEL)");
      const body = JSON.stringify({
        model,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
        max_tokens: req.maxTokens,
        temperature: 0.2,
        ...(req.json ? { response_format: { type: "json_object" } } : {}),
      });
      const reply = await sendWithRetry("/chat/completions", { method: "POST", body }, req.timeoutMs ?? defaultTimeout);
      if (!reply.ok) failFromStatus(reply);
      const data = parseJson<ChatBody>(reply.text, "an answer");
      const choice = data.choices?.[0];
      const text = contentText(choice?.message?.content).trim();
      if (!text) {
        throw new AiError("bad_output", `the model sent an empty answer${choice?.finish_reason ? ` (${choice.finish_reason})` : ""}`);
      }
      return {
        text,
        inputTokens: Math.max(0, Math.round(data.usage?.prompt_tokens ?? 0)),
        outputTokens: Math.max(0, Math.round(data.usage?.completion_tokens ?? 0)),
        model: typeof data.model === "string" && data.model ? data.model : model,
      };
    },

    async listModels(): Promise<string[]> {
      const reply = await sendWithRetry("/models", { method: "GET" }, defaultTimeout);
      if (!reply.ok) failFromStatus(reply);
      const data = parseJson<{ data?: Array<{ id?: unknown }>; models?: Array<{ name?: unknown; id?: unknown }> }>(reply.text, "a model list");
      const raw = [...(data.data ?? []).map((m) => m.id), ...(data.models ?? []).map((m) => m.id ?? m.name)];
      const ids = raw
        .filter((x): x is string => typeof x === "string" && x.length > 0)
        .map((id) => id.replace(/^models\//, ""));
      return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
    },
  };
}
