import "server-only";
import { withBackup } from "./fallback";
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
 * Optional second provider, used when the first is rate limited or down:
 *   AI_BACKUP_API_KEY, AI_BACKUP_MODEL, AI_BACKUP_BASE_URL (default Google AI Studio's)
 * `model` is the one saved in ai_provider_configs (via ai_active_config); AI_MODEL is the fallback.
 */
export function getProvider(opts: { model?: string | null } = {}): AiProvider | null {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) return null;
  const main = createOpenAiCompatProvider({
    apiKey,
    baseUrl: process.env.AI_BASE_URL,
    reasoningEffort: process.env.AI_REASONING_EFFORT,
    model: opts.model?.trim() || process.env.AI_MODEL?.trim() || null,
  });
  const backupKey = process.env.AI_BACKUP_API_KEY?.trim();
  const backupModel = process.env.AI_BACKUP_MODEL?.trim();
  if (!backupKey || !backupModel) return main;
  return withBackup(main, createOpenAiCompatProvider({ apiKey: backupKey, baseUrl: process.env.AI_BACKUP_BASE_URL, model: backupModel }));
}

/** Whether the key is set, plus the non-secret settings. For the admin page. */
export function aiEnvStatus(): AiEnvStatus {
  return {
    keySet: Boolean(process.env.AI_API_KEY?.trim()),
    baseUrl: normaliseBaseUrl(process.env.AI_BASE_URL),
    envModel: process.env.AI_MODEL?.trim() || null,
    backupModel: process.env.AI_BACKUP_API_KEY?.trim() ? process.env.AI_BACKUP_MODEL?.trim() || null : null,
  };
}
