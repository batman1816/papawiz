import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseSourceQuestion, type SolutionContent, type SourceQuestion } from "@/services/ai/solution";

/** A database error with its SQLSTATE, so callers can tell "not premium" (42501) from "out of credits" (53400). */
export class StoreError extends Error {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

export type PaperItem = { questionId: string; position: number; hasSolution: boolean; hasFigure: boolean; gaveUp: boolean };
export type PaperStatus = { items: PaperItem[]; creditsLeft: number | null };

/** Everything the solutions flow needs from the database. The real one is below; tests use a fake. */
export interface SolutionsStore {
  paperStatus(paperId: string): Promise<PaperStatus>;
  activeModel(): Promise<string | null>;
  sourceQuestion(questionId: string): Promise<SourceQuestion>;
  isCached(questionId: string): Promise<boolean>;
  beginRequest(questionId: string, options: Record<string, unknown>): Promise<{ requestId: string; creditsLeft: number | null }>;
  finishRequest(a: {
    requestId: string;
    ok: boolean;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
    error: string | null;
  }): Promise<void>;
  saveSolution(questionId: string, promptVersion: string, content: SolutionContent, requestId: string): Promise<void>;
}

const statusSchema = z.object({
  items: z.array(
    z.object({
      question_id: z.string(),
      position: z.number(),
      has_solution: z.boolean(),
      has_figure: z.boolean(),
      gave_up: z.boolean(),
    }),
  ),
  credits_left: z.number().nullable(),
});

const beginSchema = z.object({ request_id: z.string(), credits_left: z.number().nullable() });

type Failure = { code?: string; message?: string } | null;

function fail(error: NonNullable<Failure>): never {
  throw new StoreError(error.message ?? "database error", error.code);
}

/** The store on a signed-in Supabase client: every call goes through an RPC that checks premium and credits in the database. */
export function supabaseStore(supabase: SupabaseClient): SolutionsStore {
  return {
    async paperStatus(paperId) {
      const { data, error } = await supabase.rpc("ai_paper_solution_status", { p_paper: paperId });
      if (error) fail(error);
      const s = statusSchema.parse(data);
      return {
        creditsLeft: s.credits_left,
        items: s.items.map((i) => ({
          questionId: i.question_id,
          position: i.position,
          hasSolution: i.has_solution,
          hasFigure: i.has_figure,
          gaveUp: i.gave_up,
        })),
      };
    },

    async activeModel() {
      const { data, error } = await supabase.rpc("ai_active_config", { p_purpose: "solution" });
      if (error) fail(error);
      const m = (data as { model?: unknown } | null)?.model;
      return typeof m === "string" && m.trim() ? m.trim() : null;
    },

    async sourceQuestion(questionId) {
      const { data, error } = await supabase.rpc("ai_source_question", { p_question: questionId });
      if (error) fail(error);
      return parseSourceQuestion(data);
    },

    async isCached(questionId) {
      const { data, error } = await supabase.from("ai_solutions").select("id").eq("question_id", questionId).limit(1);
      if (error) fail(error);
      return (data ?? []).length > 0;
    },

    async beginRequest(questionId, options) {
      const { data, error } = await supabase.rpc("ai_begin_request", { p_source: questionId, p_kind: "solution", p_options: options });
      if (error) fail(error);
      const r = beginSchema.parse(data);
      return { requestId: r.request_id, creditsLeft: r.credits_left };
    },

    async finishRequest(a) {
      const { error } = await supabase.rpc("ai_finish_request", {
        p_request: a.requestId,
        p_ok: a.ok,
        p_provider: a.provider,
        p_model: a.model,
        p_input: a.inputTokens,
        p_output: a.outputTokens,
        p_latency: a.latencyMs,
        p_error: a.error,
      });
      if (error) fail(error);
    },

    async saveSolution(questionId, promptVersion, content, requestId) {
      const { error } = await supabase.rpc("ai_save_solution", {
        p_question: questionId,
        p_prompt_version: promptVersion,
        p_content: content,
        p_request: requestId,
      });
      if (error) fail(error);
    },
  };
}
