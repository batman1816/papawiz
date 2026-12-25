"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { NOTE_MAX, PROBLEMS, type Problem } from "./report";

export type Saved = { ok: true } | { ok: false; message: string; signIn?: boolean };

const SIGN_IN: Saved = { ok: false, message: "your session ran out. sign in again.", signIn: true };
const signedOut = (error: { code?: string }) => error.code === "42501" || error.code === "PGRST301" || error.code === "PGRST303";

const progress = z.object({ key: z.string().max(60), done: z.boolean().optional(), saved: z.boolean().optional() });

/** Ticks a paper as done or saves it. What is left out stays as it is. */
export async function saveProgressAction(input: z.input<typeof progress>): Promise<Saved> {
  const { data } = progress.safeParse(input);
  if (!data) return { ok: false, message: "couldn't save that. refresh the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("paper_progress_set", { p_key: data.key, p_done: data.done ?? null, p_bookmarked: data.saved ?? null });
  if (error && signedOut(error)) return SIGN_IN;
  if (error?.code === "53400") return { ok: false, message: "2000 papers is the most we can keep. respect. untick one to add this." };
  if (error) return { ok: false, message: "couldn't save that. try again in a minute." };
  revalidatePath("/(site)/past-papers/[code]", "page"); // so going back to the list shows it
  return { ok: true };
}

const report = z.object({
  file: z.string().uuid(),
  page: z.number().int().min(1).max(200),
  problem: z.enum(Object.keys(PROBLEMS) as [Problem, ...Problem[]]),
  note: z.string().trim().max(NOTE_MAX),
});

/** A student tells us something is wrong with a PDF. The database allows one open report of each kind per page, and 20 a day. */
export async function reportPaperAction(input: z.input<typeof report>): Promise<Saved> {
  const { data } = report.safeParse(input);
  if (!data) return { ok: false, message: "check the report and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("report_paper", { p_file: data.file, p_reason: data.problem, p_page: data.page, p_note: data.note || null });
  if (!error) return { ok: true };
  if (signedOut(error)) return SIGN_IN;
  if (error.code === "23505") return { ok: false, message: "you already told us about this one. we're on it." };
  if (error.code === "53400") return { ok: false, message: "that's 20 reports today, the most we take. come back tomorrow." };
  if (error.code === "P0002") return { ok: false, message: "this paper isn't here anymore. refresh the page." };
  return { ok: false, message: "couldn't send that. try again in a minute." };
}
