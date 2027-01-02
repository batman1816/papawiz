import { MY_DAY_USED_UP } from "@/features/ai/store";
import {
  MARKING_PROMPT_VERSION,
  MARK_MAX_TOKENS,
  READ_MAX_TOKENS,
  addUsage,
  answerText,
  askJson,
  assignAnswers,
  buildMarkPrompt,
  buildReadPrompt,
  buildResult,
  countSteps,
  hasNotes,
  nextStep,
  parseMarkReply,
  parseMarkingSource,
  parseNotes,
  parseReadReply,
  parseReading,
  type AskUsage,
  type MarkItem,
  type Reading,
} from "@/services/ai/marking";
import type { AiErrorKind, AiProvider } from "@/services/ai/types";
import { StoreError, type MarkingStore, type SubmissionRow } from "./store";
import type { MarkingPhase, MarkingProgress } from "./types";

/** One call does one step (read up to 4 photos, or mark up to 8 questions, or finish) and must end well inside this. */
export const STEP_BUDGET_MS = 240_000;

export type MarkingDeps = {
  store: MarkingStore;
  /** The provider for this model (the saved one, else AI_MODEL), or null when no key is set. */
  getProvider: (model: string | null) => AiProvider | null;
  now?: () => number;
  stepBudgetMs?: number;
  pagesPerRead?: number;
  perMark?: number;
};

export const MSG = {
  not_premium: "checking solved papers is a premium thing. upgrade to unlock it 💎",
  not_configured: "ai isn't switched on yet. the owner still has to add the key.",
  no_model: "no ai model is chosen for marking yet. an admin picks one on /admin/ai.",
  out_of_credits: "you've used all your ai credits for this month. marking a paper costs 3. they come back next month.",
  my_day_used_up: "you've used your ai calls for today. they reset at 6am bangladesh time (midnight utc).",
  day_used_up: "the free ai has used up today's allowance for everyone. it resets at 6am bangladesh time (midnight utc).",
  signed_out: "your session ran out. sign in again, then retry.",
  not_found: "couldn't find that check. it might have been deleted.",
  generic: "something went wrong on our side. try again in a minute.",
  rate_limited: "the free ai is busy right now (it hit its rate limit). wait a minute and try again.",
  timeout: "the ai took too long to answer. try again in a minute.",
  upstream: "the ai provider had a problem. try again in a minute.",
  bad_output: "the ai gave an answer we couldn't use. try again.",
  photos_gone: "the photos for this check are already deleted, so it can't be marked. start a new check.",
  photos_missing: "some of your photos didn't make it up. start a new check and upload them again.",
  photo_open: "couldn't open one of your photos. try again.",
  no_questions: "this paper has no questions we can mark yet.",
  not_started: "press start first.",
  stuck: "this check got stuck.",
  expired: "this check ran out of time (photos are kept for 7 days at most). start a new one.",
} as const;

const NONE = { readDone: 0, readTotal: 0, markDone: 0, markTotal: 0 } as const;

function progress(state: MarkingProgress["state"], message: string, extra: Partial<MarkingProgress> = {}): MarkingProgress {
  return { state, message, phase: "idle", ...NONE, canRetry: false, ...extra };
}

/** A database or storage error as a progress card. */
export function progressFromError(e: unknown): MarkingProgress {
  const code = e instanceof StoreError ? e.code : undefined;
  const msg = e instanceof Error ? e.message : "";
  if (code === "42501" && /sign in/i.test(msg)) return progress("error", MSG.signed_out);
  if (code === "42501") return progress("not_premium", MSG.not_premium);
  if (code === "53400") return progress("out_of_credits", MSG.out_of_credits);
  if (code === MY_DAY_USED_UP) return progress("error", MSG.my_day_used_up);
  if (code === "AIDAY") return progress("error", MSG.day_used_up);
  if (code === "P0002") return progress("error", MSG.not_found);
  if (code === "PGRST301") return progress("error", MSG.signed_out);
  return progress("error", MSG.generic);
}

function aiMessage(kind: AiErrorKind): string {
  switch (kind) {
    case "rate_limited":
      return MSG.rate_limited;
    case "timeout":
      return MSG.timeout;
    case "bad_output":
      return MSG.bad_output;
    case "not_configured":
      return MSG.not_configured;
    default:
      return MSG.upstream;
  }
}

function counts(items: readonly MarkItem[], reading: Reading, sub: SubmissionRow, deps: MarkingDeps) {
  return countSteps(items, reading, sub.pageCount, { pagesPerRead: deps.pagesPerRead, perMark: deps.perMark });
}

function working(phase: MarkingPhase, items: readonly MarkItem[], reading: Reading, sub: SubmissionRow, deps: MarkingDeps, message: string): MarkingProgress {
  return progress("working", message, { phase, ...counts(items, reading, sub, deps), canRetry: true });
}

function doneProgress(): MarkingProgress {
  return progress("done", "all marked ✅", { phase: "finishing" });
}

/** Where a check stands, for the page. No AI calls. */
export async function markingStatus(deps: MarkingDeps, id: string): Promise<MarkingProgress> {
  let sub: SubmissionRow;
  try {
    sub = await deps.store.get(id);
  } catch (e) {
    return progressFromError(e);
  }
  if (sub.status === "done") return doneProgress();
  if (sub.status === "expired" || sub.photosDeletedAt) return progress("error", sub.status === "expired" ? MSG.expired : MSG.photos_gone);
  const reading = parseReading(sub.reading);
  const done = readCounts(reading, sub);
  return progress(sub.status === "failed" ? "error" : "working", sub.status === "failed" ? (sub.error ?? MSG.generic) : "ready when you are.", {
    phase: sub.status === "marking" ? "reading" : "idle",
    ...done,
    canRetry: true,
  });
}

function readCounts(reading: Reading, sub: SubmissionRow) {
  return { ...NONE, readDone: reading.readBatches, readTotal: Math.ceil(sub.pageCount / 4) };
}

/** Stops the job: gives the credits back (request closed as failed), keeps what was read, tells the person. */
async function failJob(deps: MarkingDeps, sub: SubmissionRow, provider: AiProvider | null, reading: Reading, message: string, detail: string, canRetry = true): Promise<MarkingProgress> {
  const { store } = deps;
  if (sub.requestId) {
    await store
      .finishRequest({
        requestId: sub.requestId,
        ok: false,
        provider: provider?.name ?? "unknown",
        model: reading.usage.model ?? provider?.model ?? "unknown",
        inputTokens: reading.usage.inputTokens,
        outputTokens: reading.usage.outputTokens,
        latencyMs: reading.usage.latencyMs,
        error: detail.slice(0, 300),
      })
      .catch(() => undefined); // never mask the real outcome; a stuck 'running' row is harmless
  }
  await store.save(sub.id, { status: "failed", error: message, reading, requestId: null }).catch(() => undefined);
  return progress("error", `${message} no credits were used.${canRetry ? " your photos are still here, so you can try again." : ""}`, {
    canRetry,
    readDone: reading.readBatches,
    readTotal: Math.ceil(sub.pageCount / (deps.pagesPerRead ?? 4)),
  });
}

/**
 * Begins (or resumes) marking: checks the photos are all there, opens ONE 'grade' request for the whole check
 * (3 credits) and moves the check to 'marking'. Safe to call again after a failure: what was already read stays.
 */
export async function startMarking(deps: MarkingDeps, id: string): Promise<MarkingProgress> {
  const { store } = deps;
  let sub: SubmissionRow;
  let model: string | null;
  try {
    sub = await store.get(id);
    if (sub.status === "done") return doneProgress();
    if (sub.status === "expired") return progress("error", MSG.expired);
    if (sub.photosDeletedAt) return progress("error", MSG.photos_gone);
    model = await store.activeModel();
  } catch (e) {
    return progressFromError(e);
  }

  const provider = deps.getProvider(model);
  if (!provider) return progress("not_configured", MSG.not_configured, { canRetry: true });
  if (!provider.model) return progress("not_configured", MSG.no_model, { canRetry: true });

  let items: MarkItem[];
  try {
    items = parseMarkingSource(await store.source(id));
    if ((await store.photoCount(id)) < sub.pageCount) return progress("error", MSG.photos_missing);
  } catch (e) {
    if (e instanceof StoreError) return progressFromError(e);
    return progress("error", MSG.generic);
  }
  if (items.length === 0) return progress("error", MSG.no_questions);

  const reading = parseReading(sub.reading);
  let requestId = sub.status === "marking" ? sub.requestId : null;
  try {
    if (!requestId) {
      const begun = await store.beginRequest({ submission: id, pages: sub.pageCount, prompt_version: MARKING_PROMPT_VERSION });
      requestId = begun.requestId;
    }
    await store.save(id, { status: "marking", error: null, requestId, reading });
  } catch (e) {
    if (requestId && requestId !== sub.requestId) {
      await store
        .finishRequest({ requestId, ok: false, provider: provider.name, model: provider.model, inputTokens: 0, outputTokens: 0, latencyMs: 0, error: "save_failed" })
        .catch(() => undefined);
    }
    return progressFromError(e);
  }
  return working("reading", items, reading, { ...sub, requestId }, deps, "starting…");
}

/** Does ONE step of marking (read up to 4 photos, mark up to 8 questions, or finish). Call again while the state is 'working'. */
export async function markStep(deps: MarkingDeps, id: string): Promise<MarkingProgress> {
  const { store } = deps;
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.stepBudgetMs ?? STEP_BUDGET_MS);

  let sub: SubmissionRow;
  let model: string | null;
  try {
    sub = await store.get(id);
    if (sub.status === "done") return doneProgress();
    if (sub.status === "expired") return progress("error", MSG.expired);
    if (sub.photosDeletedAt) return progress("error", MSG.photos_gone);
    if (sub.status !== "marking") return progress("error", sub.status === "failed" ? (sub.error ?? MSG.generic) : MSG.not_started, { canRetry: true });
    model = await store.activeModel();
  } catch (e) {
    return progressFromError(e);
  }

  let reading = parseReading(sub.reading);
  const provider = deps.getProvider(model);
  if (!provider || !provider.model) return failJob(deps, sub, provider, reading, provider ? MSG.no_model : MSG.not_configured, "not_configured");

  let items: MarkItem[];
  try {
    items = parseMarkingSource(await store.source(id));
  } catch (e) {
    if (e instanceof StoreError && ["42501", "P0002", "PGRST301"].includes(e.code ?? "")) return progressFromError(e);
    return failJob(deps, sub, provider, reading, MSG.generic, "source_unreadable");
  }

  const step = nextStep(items, reading, sub.pageCount, { pagesPerRead: deps.pagesPerRead, perMark: deps.perMark });

  const stepFailed = (kind: AiErrorKind, usage: AskUsage, detail: string) =>
    failJob(deps, sub, provider, addUsage(reading, usage), aiMessage(kind), `${kind}: ${detail}`);

  // Before anything goes to the AI: a check may take only as many steps as it can need, whatever the saved reading says.
  if (step.kind !== "finish") {
    try {
      await store.countStep(id);
    } catch (e) {
      return failJob(deps, sub, provider, reading, MSG.stuck, `step_refused: ${e instanceof Error ? e.message : "unknown"}`);
    }
  }

  if (step.kind === "read") {
    let images: string[];
    try {
      images = await store.pageImages(id, step.pages);
    } catch {
      return failJob(deps, sub, provider, reading, MSG.photo_open, "photo_unreadable");
    }
    const res = await askJson(
      provider,
      (problem) => buildReadPrompt(items, step.pages, sub.pageCount, problem),
      (text) => parseReadReply(text),
      { maxTokens: READ_MAX_TOKENS, images, now, deadline },
    );
    if (!res.ok) return stepFailed(res.kind, res.usage, res.message);
    const answers = res.value.map((a) => ({ ...a, page: a.page ?? null }));
    reading = addUsage({ ...reading, readBatches: reading.readBatches + 1, answers: [...reading.answers, ...answers] }, res.usage);
    try {
      await store.save(id, { reading });
    } catch {
      return failJob(deps, sub, provider, reading, MSG.generic, "save_failed");
    }
    const next = nextStep(items, reading, sub.pageCount, { pagesPerRead: deps.pagesPerRead, perMark: deps.perMark });
    return working(next.kind === "read" ? "reading" : next.kind === "mark" ? "marking" : "finishing", items, reading, sub, deps, next.kind === "read" ? "reading your pages…" : "marking…");
  }

  if (step.kind === "mark") {
    const { placed } = assignAnswers(items, reading.answers);
    // a help for the wording only: marking works the same without them
    const notes = parseNotes(await store.notes(id).catch(() => null));
    const jobs = step.keys.map((k) => items.find((i) => i.key === k)!).map((item) => ({ item, answer: answerText(placed.get(item.key) ?? []), note: notes.get(item.key) }));
    const res = await askJson(
      provider,
      (problem) => buildMarkPrompt(jobs, problem),
      (text, attempt) => parseMarkReply(text, jobs, attempt),
      { maxTokens: MARK_MAX_TOKENS, now, deadline },
    );
    if (!res.ok) return stepFailed(res.kind, res.usage, res.message);
    reading = addUsage({ ...reading, marked: { ...reading.marked, ...res.value }, ...(hasNotes(jobs) && { noted: true }) }, res.usage);
    try {
      await store.save(id, { reading });
    } catch {
      return failJob(deps, sub, provider, reading, MSG.generic, "save_failed");
    }
    const next = nextStep(items, reading, sub.pageCount, { pagesPerRead: deps.pagesPerRead, perMark: deps.perMark });
    return working(next.kind === "mark" ? "marking" : "finishing", items, reading, sub, deps, "marking…");
  }

  // finish: work out the result, save it, then close the request and delete the photos.
  const result = buildResult(items, reading, { model: reading.usage.model ?? provider.model });
  try {
    await store.saveResult(id, { result, awarded: result.awarded, total: result.total });
  } catch {
    return failJob(deps, sub, provider, reading, MSG.generic, "save_result_failed");
  }
  if (sub.requestId) {
    await store
      .finishRequest({
        requestId: sub.requestId,
        ok: true,
        provider: provider.name,
        model: reading.usage.model ?? provider.model,
        inputTokens: reading.usage.inputTokens,
        outputTokens: reading.usage.outputTokens,
        latencyMs: reading.usage.latencyMs,
        error: null,
      })
      .catch(() => undefined);
  }
  // Photos go now. If storage refuses, the hourly cleanup job does it: nothing to worry the person with.
  await store.deletePhotos(id).catch(() => false);
  return doneProgress();
}
