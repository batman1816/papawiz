"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ADMIN_ONLY, friendlyDbError, type ActionState } from "@/lib/action-state";
import { getAccount, getUser, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AiError, getProvider } from "@/services/ai";
import { DAILY_CAP_KEY, parseDailyCap } from "./daily-cap";
import { AI_TASK_KEYS, type AiTask } from "./tasks";

/** What the /admin/ai forms get back. `models` is only set by "load models". */
export type AiAdminState = ActionState & { models?: string[] };

async function adminGuard(): Promise<{ ok: true } | { ok: false; state: AiAdminState }> {
  const user = await getUser();
  if (!user) return { ok: false, state: { error: "your session ran out. sign in again, then retry." } };
  const account = await getAccount();
  if (!account || !isStaff(account, ["admin"])) return { ok: false, state: { error: ADMIN_ONLY } };
  return { ok: true };
}

const NOT_SET = "no ai key is set on the server yet. add AI_API_KEY in the host's environment variables, then redeploy.";

const modelSchema = z
  .string()
  .trim()
  .min(1, "pick or type a model name.")
  .max(120, "that model name is too long.")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/, "model names use letters, numbers and . _ : / - only.");

/** Asks the provider which models this key can use. */
export async function loadModelsAction(_prev: AiAdminState, _form: FormData): Promise<AiAdminState> {
  const g = await adminGuard();
  if (!g.ok) return g.state;
  const provider = getProvider();
  if (!provider) return { error: NOT_SET };
  try {
    const models = await provider.listModels();
    if (models.length === 0) return { error: "the provider answered but listed no models. type the name yourself." };
    return { models, message: `found ${models.length} models. pick one, then hit use this model.` };
  } catch (e) {
    return { error: e instanceof AiError ? e.message : "couldn't reach the ai provider. try again in a minute." };
  }
}

const purposeSchema = z.enum(AI_TASK_KEYS, { error: "pick which job this model is for." });

/** Makes one model the active one for ONE job: only that job's other configs are switched off. */
export async function saveModelAction(prev: AiAdminState, form: FormData): Promise<AiAdminState> {
  const g = await adminGuard();
  if (!g.ok) return { ...prev, ...g.state };
  const parsed = modelSchema.safeParse(form.get("model"));
  if (!parsed.success) return { ...prev, error: parsed.error.issues[0]?.message ?? "check the model name." };
  const purpose = purposeSchema.safeParse(form.get("purpose") ?? "generate");
  if (!purpose.success) return { ...prev, error: purpose.error.issues[0]?.message ?? "pick which job this is for." };
  const task: AiTask = purpose.data;

  const supabase = await createClient();
  const off = await supabase.from("ai_provider_configs").update({ is_active: false }).eq("is_active", true).eq("purpose", task).select("id");
  if (off.error) return { ...prev, error: friendlyDbError(off.error, "couldn't switch the old model off. try again.") };
  const { data, error } = await supabase
    .from("ai_provider_configs")
    .upsert(
      { name: task, provider: "openai-compatible", model: parsed.data, purpose: task, is_active: true, updated_at: new Date().toISOString() },
      { onConflict: "name" },
    )
    .select("id");
  if (error || !data || data.length === 0) {
    return { ...prev, error: friendlyDbError(error, "couldn't save the model. the ai falls back to AI_MODEL until you retry.") };
  }
  revalidatePath("/admin/ai");
  return { ...prev, error: undefined, message: `done ✅ ${parsed.data} is the model for ${task} now.` };
}

/** One tiny JSON call to check the key, URL and model. Costs no premium credits and writes nothing. */
export async function testConnectionAction(_prev: AiAdminState, form: FormData): Promise<AiAdminState> {
  const g = await adminGuard();
  if (!g.ok) return g.state;
  const purpose = purposeSchema.safeParse(form.get("purpose") ?? "generate");
  const task: AiTask = purpose.success ? purpose.data : "generate";

  const supabase = await createClient();
  const { data } = await supabase.from("ai_provider_configs").select("model, purpose").eq("is_active", true).in("purpose", [task, "generate"]);
  const model = data?.find((c) => c.purpose === task)?.model ?? data?.find((c) => c.purpose === "generate")?.model ?? null;
  const provider = getProvider({ model });
  if (!provider) return { error: NOT_SET };
  if (!provider.model) return { error: "no model is chosen yet. load models, pick one and save it (or set AI_MODEL)." };

  const started = Date.now();
  try {
    const r = await provider.complete({
      system: "You reply with one JSON object and nothing else.",
      user: 'Reply with {"ok": true}.',
      maxTokens: 512,
      json: true,
      timeoutMs: 30_000,
    });
    const ms = Date.now() - started;
    return { message: `works ✅ ${r.model} answered in ${ms} ms (${r.inputTokens} tokens in, ${r.outputTokens} out).` };
  } catch (e) {
    return { error: e instanceof AiError ? `${e.kind.replace("_", " ")}: ${e.message}` : "the test call failed. try again in a minute." };
  }
}

/** The whole site's daily AI allowance (shared free key). Admins write app_settings; anyone else is refused by RLS. */
export async function saveDailyCapAction(prev: AiAdminState, form: FormData): Promise<AiAdminState> {
  const g = await adminGuard();
  if (!g.ok) return { ...prev, ...g.state };
  const parsed = parseDailyCap(form.get("cap"));
  if (!parsed.ok) return { ...prev, message: undefined, error: parsed.error };
  const supabase = await createClient();
  // Not public: only the database functions and admins read it.
  const { error } = await supabase
    .from("app_settings")
    .upsert({ key: DAILY_CAP_KEY, value: parsed.value, is_public: false }, { onConflict: "key" });
  if (error) return { ...prev, message: undefined, error: friendlyDbError(error, "couldn't save the daily cap. nothing changed, try again.") };
  revalidatePath("/admin/ai");
  return { ...prev, error: undefined, message: `saved ✅ the site can make ${parsed.value} AI calls a day now.` };
}
