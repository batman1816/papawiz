import "server-only";
import { createOpenAiCompatProvider, normaliseBaseUrl } from "./openai-compat";
import type { AiEnvStatus, AiProvider } from "./types";

export * from "./types";
export { DEFAULT_BASE_URL } from "./openai-compat";

/**
 * The provider for this server, or null when AI_API_KEY is not set (the feature then reports "not configured").
 *   AI_API_KEY   the key (server only, never sent to the browser or stored in the database)
 *   AI_BASE_URL  OpenAI-compatible base URL, default Google AI Studio's
 *   AI_MODEL     fallback model when none is saved on /admin/ai
 *   AI_REASONING_EFFORT  optional: low | medium | high | off (default low on Google's endpoint)
 * `model` is the one saved in ai_provider_configs (via ai_active_config); AI_MODEL is the fallback.
 */
export function getProvider(opts: { model?: string | null } = {}): AiProvider | null {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) return null;
  return createOpenAiCompatProvider({
    apiKey,
    baseUrl: process.env.AI_BASE_URL,
    reasoningEffort: process.env.AI_REASONING_EFFORT,
    model: opts.model?.trim() || process.env.AI_MODEL?.trim() || null,
  });
}

/** Whether the key is set, plus the non-secret settings. For the admin page. */
export function aiEnvStatus(): AiEnvStatus {
  return {
    keySet: Boolean(process.env.AI_API_KEY?.trim()),
    baseUrl: normaliseBaseUrl(process.env.AI_BASE_URL),
    envModel: process.env.AI_MODEL?.trim() || null,
  };
}
