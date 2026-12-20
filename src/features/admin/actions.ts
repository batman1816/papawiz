"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { ADMIN_ONLY, friendlyDbError, type ActionState } from "@/lib/action-state";
import { getAccount, getUser, isStaff, type Account } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  claimSchema,
  decideRequestSchema,
  grantPremiumSchema,
  messageStatusSchema,
  methodRowsFromForm,
  noticeSchema,
  paymentSchema,
  pricesSchema,
  reviewItemSchema,
  reviewQuestionSchema,
  settingsIssues,
} from "./schemas";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Guard = { ok: true; supabase: Supabase; userId: string; account: Account } | { ok: false; state: ActionState };

/** Every admin action starts here: signed in and on the team. The database checks the exact role. */
async function staffGuard(): Promise<Guard> {
  const user = await getUser();
  if (!user) return { ok: false, state: { error: "your session ran out. sign in again, then retry." } };
  const account = await getAccount();
  if (!account || !isStaff(account)) return { ok: false, state: { error: "that's for the papawiz team only." } };
  return { ok: true, supabase: await createClient(), userId: user.id, account };
}

const first = (error: { issues: { message: string }[] }) => error.issues[0]?.message ?? "check the form and try again.";

// ---- premium requests --------------------------------------------------------------------

export async function decideRequestAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = decideRequestSchema.safeParse({
    request_id: form.get("request_id"),
    decision: form.get("decision"),
    note: form.get("note") ?? "",
  });
  if (!parsed.success) return { error: first(parsed.error) };
  const { error } = await g.supabase.rpc("admin_decide_premium_request", {
    p_request: parsed.data.request_id,
    p_approve: parsed.data.decision === "approve",
    p_note: parsed.data.note || null,
  });
  if (error) return { error: friendlyDbError(error, "couldn't save that decision. try again.") };
  revalidatePath("/admin/requests");
  revalidatePath("/admin");
  return { message: parsed.data.decision === "approve" ? "approved ✅ premium is on for them." : "rejected." };
}

// ---- users -------------------------------------------------------------------------------

export async function grantPremiumAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = grantPremiumSchema.safeParse({ user_id: form.get("user_id"), days: form.get("days"), note: form.get("note") ?? "" });
  if (!parsed.success) return { error: first(parsed.error) };
  const { error } = await g.supabase.rpc("admin_grant_premium", {
    p_user: parsed.data.user_id,
    p_days: parsed.data.days,
    p_note: parsed.data.note || null,
  });
  if (error) return { error: friendlyDbError(error, "couldn't grant premium. try again.") };
  revalidatePath("/admin/users");
  revalidatePath("/admin");
  return { message: `done ✅ ${parsed.data.days} days of premium added.` };
}

// ---- messages ----------------------------------------------------------------------------

export async function setMessageStatusAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = messageStatusSchema.safeParse({ message_id: form.get("message_id"), status: form.get("status") });
  if (!parsed.success) return { error: first(parsed.error) };
  const { data, error } = await g.supabase
    .from("contact_messages")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.message_id)
    .select("id");
  if (error) return { error: friendlyDbError(error, "couldn't update that message. try again.") };
  // RLS hides refused rows instead of raising, so "nothing changed" means "not allowed" (or gone).
  if (!data || data.length === 0) {
    return { error: isStaff(g.account, ["admin"]) ? "that message is gone. refresh the page." : ADMIN_ONLY };
  }
  revalidatePath("/admin/messages");
  revalidatePath("/admin");
  return { message: `marked ${parsed.data.status}.` };
}

// ---- review ------------------------------------------------------------------------------

export async function reviewQuestionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = reviewQuestionSchema.safeParse({ question_id: form.get("question_id"), decision: form.get("decision") });
  if (!parsed.success) return { error: first(parsed.error) };
  const approve = parsed.data.decision === "approve";
  const now = new Date().toISOString();

  const { data, error } = await g.supabase
    .from("questions")
    .update(approve ? { status: "approved", verified_at: now, verified_by: g.userId } : { status: "rejected" })
    .eq("id", parsed.data.question_id)
    .eq("status", "needs_review")
    .select("id");
  if (error) {
    if (error.code === "23514") {
      return { error: "can't approve yet: its licence isn't verified (it must be permitted, licensed or owner-authorised). fix the licence first." };
    }
    return { error: friendlyDbError(error, "couldn't save that review. try again.") };
  }
  if (!data || data.length === 0) {
    return {
      error: isStaff(g.account, ["reviewer", "content_editor", "admin"])
        ? "it's not waiting for review anymore (someone got there first?). refresh the page."
        : "only reviewers and content editors can approve questions.",
    };
  }

  // Close the open review items about this question.
  await g.supabase
    .from("review_items")
    .update({ status: "resolved", resolved_by: g.userId, resolved_at: now })
    .eq("entity_type", "question")
    .eq("entity_id", parsed.data.question_id)
    .eq("status", "open");

  revalidatePath("/admin/review");
  revalidatePath("/admin");
  return { message: approve ? "approved ✅" : "rejected." };
}

export async function resolveReviewItemAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = reviewItemSchema.safeParse({ item_id: form.get("item_id"), outcome: form.get("outcome") });
  if (!parsed.success) return { error: first(parsed.error) };
  const { data, error } = await g.supabase
    .from("review_items")
    .update({ status: parsed.data.outcome, resolved_by: g.userId, resolved_at: new Date().toISOString() })
    .eq("id", parsed.data.item_id)
    .eq("status", "open")
    .select("id");
  if (error) return { error: friendlyDbError(error, "couldn't update that item. try again.") };
  if (!data || data.length === 0) return { error: "that item isn't open anymore, or your role can't change it. refresh the page." };
  revalidatePath("/admin/review");
  revalidatePath("/admin");
  return { message: parsed.data.outcome === "resolved" ? "resolved ✅" : "dismissed." };
}

// ---- settings ----------------------------------------------------------------------------

async function saveSetting(g: Extract<Guard, { ok: true }>, key: string, value: unknown): Promise<ActionState> {
  // Upsert runs the insert policy too, so a non-admin gets a clear refusal instead of a silent no-op.
  const { error } = await g.supabase.from("app_settings").upsert({ key, value, is_public: true }, { onConflict: "key" });
  if (error) return { error: friendlyDbError(error, "couldn't save. nothing changed, try again.") };
  // Public pages read settings through a cache tagged "settings": expire it now so they update.
  revalidateTag("settings", { expire: 0 });
  revalidatePath("/admin/settings");
  return { message: "saved ✅ the public pages update right away." };
}

export async function savePricesAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = pricesSchema.safeParse({
    currency: form.get("currency") ?? "BDT",
    monthly: form.get("monthly"),
    yearly: form.get("yearly"),
    confirmed_by_owner: form.get("confirmed_by_owner") === "on",
  });
  if (!parsed.success) return { error: settingsIssues(parsed.error) };
  const p = parsed.data;
  return saveSetting(g, "billing.prices", {
    currency: p.currency,
    premium: { monthly: p.monthly, yearly: p.yearly },
    confirmed_by_owner: p.confirmed_by_owner,
  });
}

export async function savePaymentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = paymentSchema.safeParse({ methods: methodRowsFromForm(form), instructions: form.get("instructions") ?? "" });
  if (!parsed.success) return { error: settingsIssues(parsed.error) };
  return saveSetting(g, "billing.payment", parsed.data);
}

export async function saveNoticeAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = noticeSchema.safeParse({ text: form.get("text") ?? "" });
  if (!parsed.success) return { error: settingsIssues(parsed.error) };
  return saveSetting(g, "site.notice", { text: parsed.data.text || null });
}

// ---- first admin -------------------------------------------------------------------------

export async function claimAdminAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await getUser();
  if (!user) return { error: "your session ran out. sign in again, then retry." };
  const parsed = claimSchema.safeParse({ code: form.get("code") ?? "" });
  if (!parsed.success) return { error: first(parsed.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("claim_admin", { p_code: parsed.data.code });
  if (error) return { error: friendlyDbError(error, "couldn't check that code just now. try again in a minute.") };
  if (data !== true) return { error: "that code didn't work (or an admin already exists)." };
  revalidatePath("/", "layout");
  redirect("/admin");
}
