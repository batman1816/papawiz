"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { formValues, friendlyDbError, zodFieldErrors, type ActionState } from "@/lib/action-state";
import { getPublicSettings } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";
import { payableMethods } from "./money";
import { requestIdSchema, UPGRADE_FIELDS, upgradeSchema } from "./schemas";

const SIGNED_OUT = "your session ran out. sign in again, then retry.";

export async function requestPremiumAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const values = formValues(form, UPGRADE_FIELDS);
  const user = await getUser();
  if (!user) return { error: SIGNED_OUT, values };

  const parsed = upgradeSchema.safeParse({
    period: values.period,
    method: values.method ?? "",
    transaction_ref: values.transaction_ref ?? "",
    payer_account: values.payer_account ?? "",
    note: values.note ?? "",
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error), values };
  const data = parsed.data;

  // Only accept a method that is open for payments right now (settings may have changed).
  const settings = await getPublicSettings();
  if (!payableMethods(settings.payment.methods).some((m) => m.id === data.method)) {
    return { fieldErrors: { method: "pick one of the payment options shown above." }, values };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_premium", {
    p_billing_period: data.period,
    p_payment_method: data.method,
    p_transaction_ref: data.transaction_ref,
    p_payer_account: data.payer_account || null,
    p_note: data.note || null,
  });
  if (error) {
    return { error: friendlyDbError(error, "we couldn't send your request, so nothing was saved. try again in a minute."), values };
  }
  revalidatePath("/upgrade");
  revalidatePath("/account");
  redirect("/upgrade?sent=1");
}

export async function cancelPremiumRequestAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await getUser();
  if (!user) return { error: SIGNED_OUT };
  const id = requestIdSchema.safeParse(form.get("request_id"));
  if (!id.success) return { error: "that request couldn't be found. refresh the page." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_premium_request", { p_request: id.data });
  if (error) return { error: friendlyDbError(error, "we couldn't cancel it just now. try again in a minute.") };

  revalidatePath("/upgrade");
  revalidatePath("/account");
  redirect(form.get("back") === "/account" ? "/account?canceled=1" : "/upgrade?canceled=1");
}
