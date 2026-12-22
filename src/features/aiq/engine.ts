import { MY_DAY_USED_UP } from "@/features/ai/store";
import {
  PROMPT_VERSION,
  generateQuestions,
  resolveTarget,
  unverifiableReport,
  validateQuestions,
  type NewQuestion,
  type QuestionOptions,
  type ValidationReport,
} from "@/services/ai/question";
import type { AiErrorKind, AiProvider } from "@/services/ai/types";
import { toQuestion } from "./parse";
import { StoreError, type AiqStore, type SaveItem } from "./store";
import type { AiqQuestion, RemakeOutcome } from "./types";

/** The whole job (generate, check, save) must finish inside this: server actions run for up to 300 s. */
export const BUDGET_MS = 250_000;

export type AiqDeps = {
  store: AiqStore;
  /** The provider for this model (the saved one, else AI_MODEL), or null when no key is set. */
  getProvider: (model: string | null) => AiProvider | null;
  now?: () => number;
  budgetMs?: number;
};

export type RemakeInput = {
  sourceId: string;
  options: QuestionOptions;
  /** A short label of the past-paper question, kept with the new ones ("0580 · May/Jun 2023 · Q5"). */
  basedOn?: string | null;
};

export const MSG = {
  not_premium: "the AI question maker is a premium thing. upgrade to unlock it 💎",
  not_configured: "ai isn't switched on yet. the owner still has to add the key.",
  no_model: "no ai model is chosen yet. an admin picks one on /admin/ai.",
  out_of_credits: "you've used all your ai credits for this month. they come back next month.",
  my_day_used_up: "you've used your ai calls for today. they reset at 6am bangladesh time (midnight utc).",
  day_used_up: "the free ai has used up today's allowance for everyone. it resets at 6am bangladesh time (midnight utc).",
  signed_out: "your session ran out. sign in again, then retry.",
  no_question: "couldn't find that question. it might have been removed.",
  figure: "this question has a diagram, graph or table. the ai can only read words, so it can't remake it. pick a question without a picture.",
  generic: "something went wrong on our side. try again in a minute.",
  rate_limited: "the free ai is busy right now (it hit its rate limit). wait a minute and try again. you weren't charged.",
  timeout: "the ai took too long to answer. try again in a minute. you weren't charged.",
  upstream: "the ai provider had a problem. try again in a minute. you weren't charged.",
  bad_output: "the ai couldn't make a good question this time (it didn't follow the rules twice). try again. you weren't charged.",
  save_failed: "the questions were made but couldn't be saved. try again. you weren't charged.",
} as const;

const EMPTY = { questions: [] as AiqQuestion[], creditsLeft: null as number | null };

/** A database error as an outcome. */
export function outcomeFromError(e: unknown): RemakeOutcome {
  const code = e instanceof StoreError ? e.code : undefined;
  const msg = e instanceof Error ? e.message : "";
  if (code === "42501" && /sign in/i.test(msg)) return { ...EMPTY, state: "error", message: MSG.signed_out };
  if (code === "42501") return { ...EMPTY, state: "not_premium", message: MSG.not_premium };
  if (code === "53400") return { ...EMPTY, state: "out_of_credits", message: MSG.out_of_credits, creditsLeft: 0 };
  if (code === MY_DAY_USED_UP) return { ...EMPTY, state: "error", message: MSG.my_day_used_up };
  if (code === "AIDAY") return { ...EMPTY, state: "error", message: MSG.day_used_up };
  if (code === "P0002") return { ...EMPTY, state: "error", message: MSG.no_question };
  if (code === "PGRST301") return { ...EMPTY, state: "error", message: MSG.signed_out };
  return { ...EMPTY, state: "error", message: MSG.generic };
}

const aiMessage = (k: AiErrorKind) =>
  k === "rate_limited" ? MSG.rate_limited : k === "timeout" ? MSG.timeout : k === "bad_output" ? MSG.bad_output : k === "not_configured" ? MSG.not_configured : MSG.upstream;

function saveItem(q: NewQuestion, report: ValidationReport, options: QuestionOptions, basedOn: string | null): SaveItem {
  return {
    content: basedOn ? { ...q.content, based_on: basedOn } : q.content,
    total_marks: q.totalMarks,
    difficulty_relation: options.difficulty,
    answers: q.answers,
    mark_scheme: q.markScheme,
    worked_solution: null,
    validation_status: report.status,
    validation_report: report,
  };
}

/** Keep the label short and plain: it ends up printed on a worksheet. */
export function cleanBasedOn(v: string | null | undefined): string | null {
  const t = (v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return t || null;
}

/**
 * Remakes one past-paper question into 1 to 3 new ones: refuses figure questions before any credit is used, begins the
 * request (premium and credits are checked there), writes, checks the answers with a second model, saves and finishes.
 * A failure after the request began gives the credits back. Never throws.
 */
export async function remakeQuestions(deps: AiqDeps, input: RemakeInput): Promise<RemakeOutcome> {
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? BUDGET_MS);
  const { store } = deps;
  const { options } = input;

  // 1. Everything that costs nothing: the source, the marks, the models.
  let source;
  let generateModel: string | null;
  let checkModel: string | null = null;
  try {
    source = await store.sourceQuestion(input.sourceId);
    if (source.hasFigure) return { ...EMPTY, state: "refused", message: MSG.figure };
    generateModel = await store.activeModel("generate");
    checkModel = await store.activeModel("validate").catch(() => null);
  } catch (e) {
    return outcomeFromError(e);
  }
  const target = resolveTarget(source, options);
  if (!target.ok) return { ...EMPTY, state: "refused", message: target.message };

  const provider = deps.getProvider(generateModel);
  if (!provider) return { ...EMPTY, state: "not_configured", message: MSG.not_configured };
  if (!provider.model) return { ...EMPTY, state: "not_configured", message: MSG.no_model };

  // 2. Begin: this is where premium, the monthly credits and the day's allowance are checked and charged.
  let begun;
  try {
    begun = await store.beginRequest(input.sourceId, {
      count: options.count,
      difficulty: options.difficulty,
      target_marks: options.targetMarks,
      marks: target.marks,
      format: options.format,
      extra: options.extra.trim().slice(0, 200),
      prompt_version: PROMPT_VERSION,
    });
  } catch (e) {
    return outcomeFromError(e);
  }

  let usage = { inputTokens: 0, outputTokens: 0, latencyMs: 0, model: provider.model as string | null };
  const finish = (ok: boolean, error: string | null) =>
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

  try {
    // 3. Write the new questions.
    const made = await generateQuestions(provider, source, options, target.marks, { now, deadline });
    usage = { ...made.usage };
    if (!made.ok) {
      await finish(false, `${made.kind}: ${made.message}`);
      return { ...EMPTY, state: "error", message: aiMessage(made.kind), creditsLeft: begun.creditsLeft === null ? null : begun.creditsLeft + options.count };
    }

    // 4. One independent check of all of them. A failed check never loses the questions.
    let reports: ValidationReport[] = made.questions.map(() => unverifiableReport("the answer check could not run, so this one is not checked."));
    const checker = checkModel === generateModel ? provider : deps.getProvider(checkModel);
    if (checker && checker.model && now() < deadline - 5_000) {
      const checked = await validateQuestions(checker, made.questions, { now, deadline });
      usage = {
        inputTokens: usage.inputTokens + checked.usage.inputTokens,
        outputTokens: usage.outputTokens + checked.usage.outputTokens,
        latencyMs: usage.latencyMs + checked.usage.latencyMs,
        model: usage.model,
      };
      if (checked.ok) reports = checked.reports;
    }

    // 5. Save.
    const basedOn = cleanBasedOn(input.basedOn) ?? cleanBasedOn([source.syllabusCode, source.number && `Q${source.number}`].filter(Boolean).join(" · "));
    let ids: string[];
    try {
      ids = await store.saveQuestions(
        begun.requestId,
        made.questions.map((q, i) => saveItem(q, reports[i]!, options, basedOn)),
      );
    } catch (e) {
      await finish(false, `save_failed: ${e instanceof Error ? e.message.slice(0, 200) : "could not save"}`);
      return { ...EMPTY, state: "error", message: MSG.save_failed };
    }
    await finish(true, null);

    const questions = made.questions.map((q, i) =>
      toQuestion({
        id: ids[i] ?? "",
        content: saveItem(q, reports[i]!, options, basedOn).content,
        total_marks: q.totalMarks,
        answers: q.answers,
        mark_scheme: q.markScheme,
        validation_status: reports[i]!.status,
        validation_report: reports[i],
        difficulty_relation: options.difficulty,
      }),
    );
    const short = made.shortBy > 0 ? ` ${made.shortBy} of the ${options.count} you asked for didn't pass the quality rules, so you got ${questions.length}.` : "";
    return {
      state: "done",
      message: `made ${questions.length} new question${questions.length === 1 ? "" : "s"}. ${AI_NOTE}${short}`,
      questions,
      creditsLeft: begun.creditsLeft,
    };
  } catch {
    await finish(false, "upstream: unexpected error");
    return { ...EMPTY, state: "error", message: MSG.generic };
  }
}

const AI_NOTE = "ai can be wrong, so read them before you use them.";
