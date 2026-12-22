import { PROMPT_VERSION, solveQuestion } from "@/services/ai/solution";
import type { AiErrorKind, AiProvider } from "@/services/ai/types";
import { MY_DAY_USED_UP, StoreError, type PaperStatus, type SolutionsStore } from "./store";
import type { SolutionsProgress } from "./types";

/** At most this many questions per call, two at a time, and stop starting new ones after the budget. */
export const BATCH_SIZE = 6;
export const CONCURRENCY = 2;
export const BUDGET_MS = 120_000;
/** Do not start a question with less than this left: the model call alone can take most of it. */
const MIN_START_MS = 15_000;

export type EngineDeps = {
  store: SolutionsStore;
  /** The provider for this model (the saved one, else AI_MODEL), or null when no key is set. */
  getProvider: (model: string | null) => AiProvider | null;
  /** Whether a key is set at all (for the read-only status). */
  isConfigured: () => boolean;
  now?: () => number;
  batchSize?: number;
  concurrency?: number;
  budgetMs?: number;
};

const MSG = {
  not_premium: "ai solutions are a premium thing. upgrade to unlock them 💎",
  not_configured: "ai isn't switched on yet. the owner still has to add the key.",
  out_of_credits: "you've used all your ai credits for this month. they come back next month.",
  day_used_up: "the free ai has used up today's allowance for everyone. it resets at 6am bangladesh time (midnight utc).",
  my_day_used_up: "you've used your ai calls for today. they reset at 6am bangladesh time (midnight utc).",
  signed_out: "your session ran out. sign in again, then retry.",
  no_paper: "couldn't find that paper. it might have been deleted.",
  generic: "something went wrong on our side. try again in a minute.",
  rate_limited: "the free ai is busy right now (it hit its rate limit). wait a minute and try again.",
  timeout: "the ai took too long to answer. try again in a minute.",
  upstream: "the ai provider had a problem. try again in a minute.",
} as const;

/** Counts for the progress card. A question is exactly one of: have, skippedFigure, failed, remaining. */
export function summarise(status: PaperStatus): Omit<SolutionsProgress, "state" | "message"> {
  let have = 0;
  let skippedFigure = 0;
  let failed = 0;
  let remaining = 0;
  for (const i of status.items) {
    if (i.hasSolution) have++;
    else if (i.hasFigure) skippedFigure++;
    else if (i.gaveUp) failed++;
    else remaining++;
  }
  return { total: status.items.length, have, skippedFigure, failed, remaining, creditsLeft: status.creditsLeft };
}

const EMPTY = { total: 0, have: 0, skippedFigure: 0, failed: 0, remaining: 0, creditsLeft: null } as const;

/** A database error as a progress card. */
export function progressFromError(e: unknown): SolutionsProgress {
  const code = e instanceof StoreError ? e.code : undefined;
  const msg = e instanceof Error ? e.message : "";
  if (code === "42501" && /sign in/i.test(msg)) return { ...EMPTY, state: "error", message: MSG.signed_out };
  if (code === "42501") return { ...EMPTY, state: "not_premium", message: MSG.not_premium };
  if (code === "53400") return { ...EMPTY, state: "out_of_credits", message: MSG.out_of_credits, creditsLeft: 0 };
  if (code === MY_DAY_USED_UP) return { ...EMPTY, state: "error", message: MSG.my_day_used_up };
  if (code === "AIDAY") return { ...EMPTY, state: "error", message: MSG.day_used_up };
  if (code === "P0002") return { ...EMPTY, state: "error", message: MSG.no_paper };
  if (code === "PGRST301") return { ...EMPTY, state: "error", message: MSG.signed_out };
  return { ...EMPTY, state: "error", message: MSG.generic };
}

function done(s: Omit<SolutionsProgress, "state" | "message">): SolutionsProgress {
  const parts = [`${s.have} solved`];
  if (s.skippedFigure) parts.push(`${s.skippedFigure} skipped (they have a diagram)`);
  if (s.failed) parts.push(`${s.failed} the ai couldn't do`);
  return { ...s, state: "done", message: `all done ✅ ${parts.join(", ")}.` };
}

/** Read-only: no AI calls. */
export async function solutionsStatus(deps: EngineDeps, paperId: string): Promise<SolutionsProgress> {
  let status: PaperStatus;
  try {
    status = await deps.store.paperStatus(paperId);
  } catch (e) {
    return progressFromError(e);
  }
  const s = summarise(status);
  if (s.remaining === 0) return done(s);
  if (!deps.isConfigured()) return { ...s, state: "not_configured", message: MSG.not_configured };
  if (s.creditsLeft !== null && s.creditsLeft <= 0) return { ...s, state: "out_of_credits", message: MSG.out_of_credits };
  return { ...s, state: "working", message: `${s.remaining} to go. hit generate and the ai writes them.` };
}

type Outcome =
  | { kind: "saved" }
  | { kind: "skipped" }
  | { kind: "failed" }
  | { kind: "stop"; reason: "not_premium" | "out_of_credits" | "day_used_up" | "my_day_used_up" | "provider"; aiKind?: AiErrorKind };

/** One question, start to finish. Always closes the request it opened: a failure gives the credit back. */
async function doQuestion(deps: EngineDeps, provider: AiProvider, paperId: string, questionId: string, deadline: number): Promise<Outcome> {
  const { store } = deps;
  try {
    if (await store.isCached(questionId)) return { kind: "skipped" }; // somebody (or another tab) just did it
    const source = await store.sourceQuestion(questionId);
    if (source.hasFigure) return { kind: "skipped" };

    const begun = await store.beginRequest(questionId, { paper: paperId, prompt_version: PROMPT_VERSION });
    const finish = (ok: boolean, usage: { model: string | null; inputTokens: number; outputTokens: number; latencyMs: number }, error: string | null) =>
      store
        .finishRequest({
          requestId: begun.requestId,
          ok,
          provider: provider.name,
          model: usage.model ?? provider.model ?? "unknown",
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          latencyMs: usage.latencyMs,
          error,
        })
        .catch(() => undefined); // never mask the real outcome; a stuck 'running' row is harmless

    let result;
    try {
      result = await solveQuestion(provider, source, { now: deps.now, deadline });
    } catch {
      await finish(false, { model: provider.model, inputTokens: 0, outputTokens: 0, latencyMs: 0 }, "upstream: unexpected error");
      return { kind: "failed" };
    }

    if (!result.ok) {
      await finish(false, result.usage, `${result.kind}: ${result.message}`);
      const providerDown = result.kind === "rate_limited" || result.kind === "not_configured" || result.kind === "timeout" || result.kind === "upstream";
      return providerDown ? { kind: "stop", reason: "provider", aiKind: result.kind as AiErrorKind } : { kind: "failed" };
    }

    try {
      await store.saveSolution(questionId, PROMPT_VERSION, result.content, begun.requestId);
    } catch (e) {
      await finish(false, result.usage, `save_failed: ${e instanceof Error ? e.message.slice(0, 200) : "could not save"}`);
      return { kind: "failed" };
    }
    await finish(true, result.usage, null);
    return { kind: "saved" };
  } catch (e) {
    // begin_request refused (premium or credits) or a read failed before anything was charged.
    if (e instanceof StoreError && e.code === "42501") return { kind: "stop", reason: "not_premium" };
    if (e instanceof StoreError && e.code === "53400") return { kind: "stop", reason: "out_of_credits" };
    if (e instanceof StoreError && e.code === MY_DAY_USED_UP) return { kind: "stop", reason: "my_day_used_up" };
    if (e instanceof StoreError && e.code === "AIDAY") return { kind: "stop", reason: "day_used_up" };
    return { kind: "failed" };
  }
}

/** Does up to a batch of questions for one paper. See the contract in features/ai/actions.ts. */
export async function generateSolutions(deps: EngineDeps, paperId: string): Promise<SolutionsProgress> {
  const now = deps.now ?? Date.now;
  const started = now();
  const deadline = started + (deps.budgetMs ?? BUDGET_MS);

  let before: PaperStatus;
  let model: string | null;
  try {
    before = await deps.store.paperStatus(paperId);
    model = await deps.store.activeModel();
  } catch (e) {
    return progressFromError(e);
  }
  const s0 = summarise(before);
  if (s0.remaining === 0) return done(s0);

  const provider = deps.getProvider(model);
  if (!provider) return { ...s0, state: "not_configured", message: MSG.not_configured };
  if (!provider.model) return { ...s0, state: "not_configured", message: "no ai model is chosen yet. an admin picks one on /admin/ai." };
  if (s0.creditsLeft !== null && s0.creditsLeft <= 0) return { ...s0, state: "out_of_credits", message: MSG.out_of_credits };

  const queue = before.items.filter((i) => !i.hasSolution && !i.hasFigure && !i.gaveUp).slice(0, deps.batchSize ?? BATCH_SIZE);

  let saved = 0;
  let failedNow = 0;
  const halt: { out: Extract<Outcome, { kind: "stop" }> | null } = { out: null };

  const worker = async () => {
    for (;;) {
      if (halt.out || now() > deadline - MIN_START_MS) return;
      const next = queue.shift();
      if (!next) return;
      const out = await doQuestion(deps, provider, paperId, next.questionId, deadline);
      if (out.kind === "saved") saved++;
      else if (out.kind === "failed") failedNow++;
      else if (out.kind === "stop") halt.out ??= out;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, deps.concurrency ?? CONCURRENCY) }, worker));

  let after: PaperStatus;
  try {
    after = await deps.store.paperStatus(paperId);
  } catch (e) {
    return progressFromError(e);
  }
  const s1 = summarise(after);
  const stop = halt.out;

  if (stop?.reason === "not_premium") return { ...s1, state: "not_premium", message: MSG.not_premium };
  if (stop?.reason === "out_of_credits") return { ...s1, state: "out_of_credits", message: MSG.out_of_credits, creditsLeft: 0 };
  if ((stop?.reason === "day_used_up" || stop?.reason === "my_day_used_up") && s1.remaining > 0) return { ...s1, state: "error", message: MSG[stop.reason] };
  if (stop?.reason === "provider" && saved === 0) {
    const k = stop.aiKind;
    if (k === "not_configured") return { ...s1, state: "not_configured", message: MSG.not_configured };
    const message = k === "rate_limited" ? MSG.rate_limited : k === "timeout" ? MSG.timeout : MSG.upstream;
    return { ...s1, state: "error", message };
  }
  if (s1.remaining === 0) return done(s1);
  if (s1.creditsLeft !== null && s1.creditsLeft <= 0) return { ...s1, state: "out_of_credits", message: MSG.out_of_credits };
  const note = failedNow > 0 ? ` ${failedNow} didn't work this time, they get one more try.` : "";
  return { ...s1, state: "working", message: `${s1.remaining} to go.${note}` };
}
