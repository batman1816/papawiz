"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TEMPLATE_COLUMNS, loadTemplates, removeUnusedAssets, toRow } from "./data";
import { TEMPLATE_NAME, defaultSettings, ownAssetsOnly, parseSettings, type TemplateRow } from "./types";

export type TemplateSummary = { id: string; name: string; is_default: boolean };
export type TemplateResult = { ok: true; template: TemplateRow; templates: TemplateRow[] } | { ok: false; message: string };
export type SimpleResult = { ok: true; templates: TemplateRow[] } | { ok: false; message: string };
export type PaperTemplateResult = { ok: true } | { ok: false; message: string };

const id = z.guid();

/** Our database's error codes in plain words. */
function friendly(error: { code?: string; message?: string } | null | undefined): string {
  switch (error?.code) {
    case "42501":
      return "saving templates is a premium thing. upgrade to keep yours (or sign in again if you just did).";
    case "53400":
      return "you've hit the limit of saved templates. delete one you don't use and try again.";
    case "22023":
      return "that template is too big. shorten the long texts.";
    case "23505":
      return "that clashed with another change. refresh and try again.";
    case "P0002":
      return "that template wasn't found.";
    default:
      return "something went wrong on our side. try again in a minute.";
  }
}

const NOT_FOUND = "that template wasn't found. it may have been deleted.";
const SIGN_IN = "your session ran out. sign in again and retry.";

async function session() {
  const user = await getUser();
  if (!user) return null;
  return { user, supabase: await createClient() };
}

async function done(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, template: TemplateRow | null, cleanup = false) {
  if (cleanup) await removeUnusedAssets(supabase, userId);
  const templates = await loadTemplates(supabase, userId).catch(() => [] as TemplateRow[]);
  revalidatePath("/account/branding");
  return template ? ({ ok: true, template, templates } as const) : ({ ok: true, templates } as const);
}

/** The signed-in user's templates (id, name, default flag) for pickers. Empty when signed out. */
export async function listMyTemplates(): Promise<TemplateSummary[]> {
  const s = await session();
  if (!s) return [];
  try {
    return (await loadTemplates(s.supabase, s.user.id)).map((t) => ({ id: t.id, name: t.name, is_default: t.is_default }));
  } catch {
    return [];
  }
}

export async function createTemplate(name: string, settings?: unknown): Promise<TemplateResult> {
  const n = TEMPLATE_NAME.safeParse(name);
  if (!n.success) return { ok: false, message: n.error.issues[0]?.message ?? "give the template a name." };
  const s = await session();
  if (!s) return { ok: false, message: SIGN_IN };
  const clean = ownAssetsOnly(settings === undefined ? defaultSettings() : parseSettings(settings), s.user.id);
  // Your first template becomes your default, so your papers use it straight away.
  const { count } = await s.supabase.from("paper_templates").select("id", { count: "exact", head: true }).eq("owner_user_id", s.user.id);
  const { data, error } = await s.supabase
    .from("paper_templates")
    .insert({ owner_user_id: s.user.id, name: n.data, settings: clean, is_default: (count ?? 0) === 0 })
    .select(TEMPLATE_COLUMNS)
    .single();
  if (error || !data) return { ok: false, message: friendly(error) };
  return (await done(s.supabase, s.user.id, toRow(data))) as TemplateResult;
}

export async function saveTemplate(templateId: string, settings: unknown, name?: string): Promise<TemplateResult> {
  if (!id.safeParse(templateId).success) return { ok: false, message: NOT_FOUND };
  const s = await session();
  if (!s) return { ok: false, message: SIGN_IN };
  const patch: { settings: unknown; name?: string } = { settings: ownAssetsOnly(parseSettings(settings), s.user.id) };
  if (name !== undefined) {
    const n = TEMPLATE_NAME.safeParse(name);
    if (!n.success) return { ok: false, message: n.error.issues[0]?.message ?? "give the template a name." };
    patch.name = n.data;
  }
  const { data, error } = await s.supabase.from("paper_templates").update(patch).eq("id", templateId).eq("owner_user_id", s.user.id).select(TEMPLATE_COLUMNS).maybeSingle();
  if (error) return { ok: false, message: friendly(error) };
  if (!data) return { ok: false, message: NOT_FOUND };
  return (await done(s.supabase, s.user.id, toRow(data), true)) as TemplateResult;
}

export async function renameTemplate(templateId: string, name: string): Promise<TemplateResult> {
  if (!id.safeParse(templateId).success) return { ok: false, message: NOT_FOUND };
  const n = TEMPLATE_NAME.safeParse(name);
  if (!n.success) return { ok: false, message: n.error.issues[0]?.message ?? "give the template a name." };
  const s = await session();
  if (!s) return { ok: false, message: SIGN_IN };
  const { data, error } = await s.supabase.from("paper_templates").update({ name: n.data }).eq("id", templateId).eq("owner_user_id", s.user.id).select(TEMPLATE_COLUMNS).maybeSingle();
  if (error) return { ok: false, message: friendly(error) };
  if (!data) return { ok: false, message: NOT_FOUND };
  return (await done(s.supabase, s.user.id, toRow(data))) as TemplateResult;
}

export async function duplicateTemplate(templateId: string): Promise<TemplateResult> {
  if (!id.safeParse(templateId).success) return { ok: false, message: NOT_FOUND };
  const s = await session();
  if (!s) return { ok: false, message: SIGN_IN };
  const { data: src, error: readError } = await s.supabase.from("paper_templates").select("name, settings").eq("id", templateId).eq("owner_user_id", s.user.id).maybeSingle();
  if (readError) return { ok: false, message: friendly(readError) };
  if (!src) return { ok: false, message: NOT_FOUND };
  const name = `${String(src.name).slice(0, 52)} copy`;
  const { data, error } = await s.supabase
    .from("paper_templates")
    .insert({ owner_user_id: s.user.id, name, settings: ownAssetsOnly(parseSettings(src.settings), s.user.id), is_default: false })
    .select(TEMPLATE_COLUMNS)
    .single();
  if (error || !data) return { ok: false, message: friendly(error) };
  return (await done(s.supabase, s.user.id, toRow(data))) as TemplateResult;
}

export async function deleteTemplate(templateId: string): Promise<SimpleResult> {
  if (!id.safeParse(templateId).success) return { ok: false, message: NOT_FOUND };
  const s = await session();
  if (!s) return { ok: false, message: SIGN_IN };
  const { data, error } = await s.supabase.from("paper_templates").delete().eq("id", templateId).eq("owner_user_id", s.user.id).select("id");
  if (error) return { ok: false, message: friendly(error) };
  if (!data || data.length === 0) return { ok: false, message: NOT_FOUND };
  return await done(s.supabase, s.user.id, null, true);
}

/** `null` clears the default: papers then print plain unless they pick a template. */
export async function setDefaultTemplate(templateId: string | null): Promise<SimpleResult> {
  if (templateId !== null && !id.safeParse(templateId).success) return { ok: false, message: NOT_FOUND };
  const s = await session();
  if (!s) return { ok: false, message: SIGN_IN };
  if (templateId !== null) {
    const { data: own } = await s.supabase.from("paper_templates").select("id").eq("id", templateId).eq("owner_user_id", s.user.id).maybeSingle();
    if (!own) return { ok: false, message: NOT_FOUND };
  }
  // One default per person (unique index): clear the old one, then set the new one.
  const cleared = await s.supabase.from("paper_templates").update({ is_default: false }).eq("owner_user_id", s.user.id).eq("is_default", true);
  if (cleared.error) return { ok: false, message: friendly(cleared.error) };
  if (templateId !== null) {
    const { error } = await s.supabase.from("paper_templates").update({ is_default: true }).eq("id", templateId).eq("owner_user_id", s.user.id);
    if (error) return { ok: false, message: friendly(error) };
  }
  return await done(s.supabase, s.user.id, null);
}

/** Picks the template a paper prints with (`null`: follow the default). Touches only template_id of your own paper. */
export async function setPaperTemplate(paperId: string, templateId: string | null): Promise<PaperTemplateResult> {
  if (!id.safeParse(paperId).success) return { ok: false, message: "that paper wasn't found." };
  if (templateId !== null && !id.safeParse(templateId).success) return { ok: false, message: NOT_FOUND };
  const s = await session();
  if (!s) return { ok: false, message: SIGN_IN };
  if (templateId !== null) {
    const { data: own } = await s.supabase.from("paper_templates").select("id").eq("id", templateId).eq("owner_user_id", s.user.id).maybeSingle();
    if (!own) return { ok: false, message: NOT_FOUND };
  }
  const { data, error } = await s.supabase.from("generated_papers").update({ template_id: templateId }).eq("id", paperId).eq("user_id", s.user.id).select("id").maybeSingle();
  if (error) return { ok: false, message: friendly(error) };
  if (!data) return { ok: false, message: "that paper wasn't found." };
  revalidatePath(`/papers/${paperId}`);
  return { ok: true };
}
