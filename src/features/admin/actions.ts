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
  invitePremiumSchema,
  revokeInviteSchema,
  revokePremiumSchema,
  messageStatusSchema,
  methodRowsFromForm,
  noticeSchema,
  paymentSchema,
  pricesSchema,
  reviewItemSchema,
  reviewQuestionSchema,
  restoreQuestionSchema,
  approveAllSchema,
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

const howLong = (days: number | null) => (days === null ? "lifetime" : days === 1 ? "1 day" : `${days} days`);

function refreshPremiumPages() {
  revalidatePath("/admin/users");
  revalidatePath("/admin/free-premium");
  revalidatePath("/admin");
}

export async function grantPremiumAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = grantPremiumSchema.safeParse({
    user_id: form.get("user_id"),
    duration: form.get("duration"),
    custom_days: form.get("custom_days") ?? "",
    label: form.get("label") ?? "",
    note: form.get("note") ?? "",
  });
  if (!parsed.success) return { error: first(parsed.error) };
  const { error } = await g.supabase.rpc("admin_grant_premium", {
    p_user: parsed.data.user_id,
    p_days: parsed.data.days,
    p_note: parsed.data.note || null,
    p_label: parsed.data.label || null,
  });
  if (error) return { error: friendlyDbError(error, "couldn't grant premium. try again.") };
  refreshPremiumPages();
  return { message: `done ✅ ${howLong(parsed.data.days)} of premium added.` };
}

export async function invitePremiumAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = invitePremiumSchema.safeParse({
    emails: form.get("emails") ?? "",
    duration: form.get("duration"),
    custom_days: form.get("custom_days") ?? "",
    label: form.get("label") ?? "",
    note: form.get("note") ?? "",
  });
  if (!parsed.success) return { error: first(parsed.error) };
  const { data, error } = await g.supabase.rpc("admin_invite_premium", {
    p_emails: parsed.data.emails,
    p_days: parsed.data.days,
    p_label: parsed.data.label || null,
    p_note: parsed.data.note || null,
  });
  if (error) return { error: friendlyDbError(error, "couldn't give premium. try again.") };
  const r = (data ?? {}) as { granted?: string[]; invited?: string[]; invalid?: string[] };
  refreshPremiumPages();
  const parts = [
    r.granted?.length ? `${r.granted.length} already on papawiz: premium is on now` : "",
    r.invited?.length ? `${r.invited.length} not signed up yet: they get it when they sign up and confirm that email` : "",
    r.invalid?.length ? `skipped (not emails): ${r.invalid.join(", ")}` : "",
  ].filter(Boolean);
  return { message: `done ✅ ${howLong(parsed.data.days)}. ${parts.join(" · ")}` };
}

export async function revokePremiumAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = revokePremiumSchema.safeParse({ user_id: form.get("user_id") });
  if (!parsed.success) return { error: first(parsed.error) };
  const { data, error } = await g.supabase.rpc("admin_revoke_premium", { p_user: parsed.data.user_id });
  if (error) return { error: friendlyDbError(error, "couldn't remove premium. try again.") };
  refreshPremiumPages();
  return { message: data ? "premium removed. they're on free now." : "nothing to remove: they had no free or manual premium." };
}

export async function revokeInviteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = revokeInviteSchema.safeParse({ invite_id: form.get("invite_id") });
  if (!parsed.success) return { error: first(parsed.error) };
  const { data, error } = await g.supabase.rpc("admin_revoke_invite", { p_invite: parsed.data.invite_id });
  if (error) return { error: friendlyDbError(error, "couldn't cancel that invite. try again.") };
  refreshPremiumPages();
  return { message: data ? "invite cancelled." : "that invite was already used or cancelled." };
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

/** Undo a reject: the question goes back to the review queue, untouched. */
export async function restoreQuestionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = restoreQuestionSchema.safeParse({ question_id: form.get("question_id") });
  if (!parsed.success) return { error: first(parsed.error) };
  const { data, error } = await g.supabase
    .from("questions")
    .update({ status: "needs_review", verified_at: null, verified_by: null })
    .eq("id", parsed.data.question_id)
    .eq("status", "rejected")
    .select("id");
  if (error) return { error: friendlyDbError(error, "couldn't restore it. try again.") };
  if (!data || data.length === 0) return { error: "it isn't rejected anymore, or your role can't change it. refresh the page." };
  revalidatePath("/admin/review");
  revalidatePath("/admin");
  return { message: "restored. it's back in the queue ✅" };
}

const APPROVABLE_LICENCES = ["permitted", "licensed", "owner_authorised"];
const BATCH = 100;

/**
 * Approve every waiting question that can be approved: licence is fine and it has a crop to print.
 * Others stay in the queue and are counted in the reply. Up to 1,000 per click.
 */
export async function approveAllAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const g = await staffGuard();
  if (!g.ok) return g.state;
  const parsed = approveAllSchema.safeParse({ confirm: form.get("confirm") });
  if (!parsed.success) return { error: first(parsed.error) };

  const { data: ready, error: readError } = await g.supabase
    .from("questions")
    .select("id, question_assets!inner(id)")
    .eq("status", "needs_review")
    .in("licence_status", APPROVABLE_LICENCES)
    .limit(1000);
  if (readError) return { error: friendlyDbError(readError, "couldn't read the queue. try again.") };
  const ids = [...new Set((ready ?? []).map((r) => r.id as string))];
  if (ids.length === 0) return { error: "nothing to approve: every waiting question needs a licence fix or a crop first." };

  const now = new Date().toISOString();
  let approved = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH);
    const { data, error } = await g.supabase
      .from("questions")
      .update({ status: "approved", verified_at: now, verified_by: g.userId })
      .in("id", chunk)
      .eq("status", "needs_review")
      .select("id");
    if (error) {
      revalidatePath("/admin/review");
      return { error: `approved ${approved} before an error stopped it. ${friendlyDbError(error, "try again.")}` };
    }
    approved += data?.length ?? 0;
    await g.supabase
      .from("review_items")
      .update({ status: "resolved", resolved_by: g.userId, resolved_at: now })
      .eq("entity_type", "question")
      .in("entity_id", chunk)
      .eq("status", "open");
  }
  if (approved === 0) return { error: "nothing was approved. only reviewers and content editors can approve questions." };

  const { count } = await g.supabase.from("questions").select("id", { count: "exact", head: true }).eq("status", "needs_review");
  revalidatePath("/admin/review");
  revalidatePath("/admin");
  return { message: `approved ${approved} ✅${count ? ` ${count} still waiting (they need a licence fix or a crop).` : ""}` };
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
