"use server";

import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import { formValues, friendlyDbError, zodFieldErrors, type ActionState } from "@/lib/action-state";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_FIELDS, profileSchema } from "./schemas";

export async function updateProfileAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const values = formValues(form, PROFILE_FIELDS);
  const user = await getUser();
  if (!user) return { error: "your session ran out. sign in again, then retry.", values };

  const parsed = profileSchema.safeParse({
    display_name: values.display_name ?? "",
    institution: values.institution ?? "",
    country_code: values.country_code ?? "",
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error), values };

  const supabase = await createClient();
  // RLS lets people update only their own row; the eq() is just to aim at it.
  const { data, error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.display_name || null,
      institution: parsed.data.institution || null,
      country_code: parsed.data.country_code || null,
    })
    .eq("id", user.id)
    .select("id");
  if (error) return { error: friendlyDbError(error, "we couldn't save that just now. try again in a minute."), values };
  if (!data || data.length === 0) {
    return { error: "we couldn't find your profile to update. message us and we'll fix it.", values };
  }
  revalidatePath("/account");
  revalidatePath("/account/settings");
  return { message: "saved ✅" };
}
