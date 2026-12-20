"use server";

import { formValues, friendlyDbError, zodFieldErrors, type ActionState } from "@/lib/action-state";
import { createClient } from "@/lib/supabase/server";
import { CONTACT_FIELDS, contactSchema } from "./schemas";

export type ContactState = ActionState & { sent?: { email: string } };

/** Public: anyone can write to us. The database rate-limits and records the user id when signed in. */
export async function sendContactAction(_prev: ContactState, form: FormData): Promise<ContactState> {
  const values = formValues(form, CONTACT_FIELDS);
  // Bots fill every field; people never see this one.
  if (String(form.get("website") ?? "").trim() !== "") return { sent: { email: values.email ?? "" } };

  const parsed = contactSchema.safeParse({
    name: values.name ?? "",
    email: values.email ?? "",
    topic: values.topic ?? "",
    message: values.message ?? "",
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { error } = await supabase.rpc("send_contact_message", {
    p_name: parsed.data.name,
    p_email: parsed.data.email,
    p_topic: parsed.data.topic,
    p_message: parsed.data.message,
  });
  if (error) return { error: friendlyDbError(error, "your message didn't send. try again in a minute."), values };
  return { sent: { email: parsed.data.email } };
}
