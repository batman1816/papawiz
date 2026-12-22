import { AiError, type AiCompletion, type AiProvider, type AiRequest } from "./types";

/** Trouble on the provider's side, where another provider may well succeed. A bad answer is not one of these. */
const SWITCH_ON: ReadonlySet<string> = new Set(["rate_limited", "upstream", "timeout"]);

/**
 * The main provider, with a second one that takes over a call when the first is rate limited, down or too slow.
 * Free tiers run out separately, so a backup key also adds capacity.
 */
export function withBackup(main: AiProvider, backup: AiProvider | null): AiProvider {
  if (!backup?.model) return main;
  return {
    name: main.name,
    model: main.model ?? backup.model,
    async complete(req: AiRequest): Promise<AiCompletion> {
      if (!main.model) return backup.complete(req);
      try {
        return await main.complete(req);
      } catch (e) {
        if (!(e instanceof AiError) || !SWITCH_ON.has(e.kind)) throw e;
        try {
          return await backup.complete(req);
        } catch {
          throw e; // the main provider's problem is the one worth reporting
        }
      }
    },
    listModels: () => main.listModels(),
  };
}
