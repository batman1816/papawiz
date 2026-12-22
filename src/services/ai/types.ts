/**
 * Provider-independent AI types. Nothing here knows about a vendor: the app talks to `AiProvider`,
 * and `openai-compat.ts` is the one implementation (any OpenAI-compatible chat API).
 */

export type AiErrorKind =
  /** No API key (or no model) is set on the server. */
  | "not_configured"
  /** The provider said slow down (HTTP 429) and the retries ran out. */
  | "rate_limited"
  /** The model answered, but not with something we can use (empty, not JSON, wrong shape, failed checks). */
  | "bad_output"
  /** The provider failed (5xx, refused the key, network). */
  | "upstream"
  /** The provider did not answer in time. */
  | "timeout";

export class AiError extends Error {
  readonly kind: AiErrorKind;
  /** HTTP status when the provider answered. */
  readonly status?: number;

  constructor(kind: AiErrorKind, message: string, status?: number) {
    super(message);
    this.name = "AiError";
    this.kind = kind;
    this.status = status;
  }
}

export type AiRequest = {
  system: string;
  user: string;
  /** Pictures for a model that can see: data URLs (data:image/jpeg;base64,...), sent after the text in this order. */
  images?: readonly string[];
  maxTokens: number;
  /** Ask for a JSON object back (response_format json_object). */
  json?: boolean;
  /** Overrides the provider's default timeout, e.g. to fit what is left of a time budget. */
  timeoutMs?: number;
};

export type AiCompletion = {
  text: string;
  inputTokens: number;
  outputTokens: number;
  /** The model the provider says it used (falls back to the one we asked for). */
  model: string;
};

export interface AiProvider {
  /** Short name stored with every request, e.g. "openai-compatible". */
  readonly name: string;
  /** The model this provider instance calls, or null when none is chosen yet. */
  readonly model: string | null;
  complete(req: AiRequest): Promise<AiCompletion>;
  /** Model ids the provider offers (GET {base}/models). */
  listModels(): Promise<string[]>;
}

/** What the server tells the admin page about the setup. Never contains the key. */
export type AiEnvStatus = { keySet: boolean; baseUrl: string; envModel: string | null; backupModel?: string | null };
