import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { StoreError } from "@/features/ai/store";
import { parseSourceQuestion, type SourceQuestion } from "@/services/ai/solution";

export { StoreError };

/** One new question as ai_save_questions wants it (shapes: migration 031). */
export type SaveItem = {
  content: unknown;
  total_marks: number;
  difficulty_relation: "same" | "easier" | "harder";
  answers: unknown;
  mark_scheme: unknown;
  worked_solution: null;
  validation_status: "passed" | "flagged" | "unverifiable";
  validation_report: unknown;
};

export interface AiqStore {
  sourceQuestion(questionId: string): Promise<SourceQuestion>;
  activeModel(purpose: "generate" | "validate"): Promise<string | null>;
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
  saveQuestions(requestId: string, items: SaveItem[]): Promise<string[]>;
}

const beginSchema = z.object({ request_id: z.string(), credits_left: z.number().nullable() });

function fail(error: { code?: string; message?: string }): never {
  throw new StoreError(error.message ?? "database error", error.code);
}

/** The store on a signed-in Supabase client: premium, credits and ownership are checked by the database functions. */
export function supabaseAiqStore(supabase: SupabaseClient): AiqStore {
  return {
    async sourceQuestion(questionId) {
      const { data, error } = await supabase.rpc("ai_source_question", { p_question: questionId });
      if (error) fail(error);
      return parseSourceQuestion(data);
    },

    async activeModel(purpose) {
      const { data, error } = await supabase.rpc("ai_active_config", { p_purpose: purpose });
      if (error) fail(error);
      const m = (data as { model?: unknown } | null)?.model;
      return typeof m === "string" && m.trim() ? m.trim() : null;
    },

    async beginRequest(questionId, options) {
      const { data, error } = await supabase.rpc("ai_begin_request", { p_source: questionId, p_kind: "generate", p_options: options });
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

    async saveQuestions(requestId, items) {
      const { data, error } = await supabase.rpc("ai_save_questions", { p_request: requestId, p_items: items });
      if (error) fail(error);
      return z.array(z.string()).parse(data);
    },
  };
}
