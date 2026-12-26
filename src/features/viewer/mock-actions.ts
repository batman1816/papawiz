"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { toMock, type Mock, type MockRow } from "./mock";

export type MockAnswer = { ok: true; mock: Mock } | { ok: false; message: string; signIn?: boolean };

const SIGN_IN: MockAnswer = { ok: false, message: "your session ran out. sign in again.", signIn: true };
const TRY_AGAIN: MockAnswer = { ok: false, message: "that didn't work. try again in a minute." };
const signedOut = (error: { code?: string }) => error.code === "42501" || error.code === "PGRST301" || error.code === "PGRST303";

/** A page from before the mock must not come back with the browser's back button: it would show the mark scheme. */
const forgetPages = () => revalidatePath("/(viewer)/past-papers/file/[id]", "page");

const start = z.object({ key: z.string().max(60), minutes: z.number().int().min(1).max(600).nullable(), marks: z.number().int().min(1).max(1000).nullable() });

/** Starts the clock on the server. The student's own numbers only count when we don't know the paper's. */
export async function startMockAction(input: z.input<typeof start>): Promise<MockAnswer> {
  const { data } = start.safeParse(input);
  if (!data) return { ok: false, message: "check the time and the marks, then try again." };
  const supabase = await createClient();
  const { data: row, error } = await supabase.rpc("mock_start", { p_key: data.key, p_minutes: data.minutes, p_total_marks: data.marks });
  if (!error) {
    forgetPages();
    return { ok: true, mock: toMock(row as MockRow) };
  }
  if (signedOut(error)) return SIGN_IN;
  if (error.code === "23505") return { ok: false, message: "you already have a mock running on another paper. refresh this page to see which one." };
  if (error.code === "53400") return { ok: false, message: "that's 20 mocks today, the most we allow. go outside. come back tomorrow." };
  if (error.code === "22023") return { ok: false, message: "type the time and the total marks from the front page of the paper." };
  return TRY_AGAIN;
}

const uuid = z.string().uuid();

/** The mock as the server has it, with the server's time. */
export async function checkMockAction(id: string): Promise<MockAnswer> {
  if (!uuid.safeParse(id).success) return TRY_AGAIN;
  const supabase = await createClient();
  const { data, error } = await supabase.from("mock_attempts").select("id, paper_key, started_at, minutes, total_marks, ended_at, end_reason, mark").eq("id", id).maybeSingle();
  if (error) return signedOut(error) ? SIGN_IN : TRY_AGAIN;
  return data ? { ok: true, mock: toMock(data as MockRow) } : SIGN_IN; // row level security hides it from everyone else
}

const finish = z.object({ id: uuid, reason: z.enum(["finished", "time_up", "left_fullscreen"]) });

export async function finishMockAction(input: z.input<typeof finish>): Promise<MockAnswer> {
  const { data } = finish.safeParse(input);
  if (!data) return TRY_AGAIN;
  const supabase = await createClient();
  const { data: row, error } = await supabase.rpc("mock_finish", { p_id: data.id, p_reason: data.reason });
  if (error) return signedOut(error) ? SIGN_IN : TRY_AGAIN;
  forgetPages();
  return { ok: true, mock: toMock(row as MockRow) };
}

const mark = z.object({ id: uuid, mark: z.number().int().min(0).max(1000) });

/** The mark the student gives themselves afterwards. */
export async function markMockAction(input: z.input<typeof mark>): Promise<MockAnswer> {
  const { data } = mark.safeParse(input);
  if (!data) return { ok: false, message: "type your mark as a number." };
  const supabase = await createClient();
  const { data: row, error } = await supabase.rpc("mock_set_mark", { p_id: data.id, p_mark: data.mark });
  if (!error) return { ok: true, mock: toMock(row as MockRow) };
  if (signedOut(error)) return SIGN_IN;
  return error.code === "22023" ? { ok: false, message: "that's more marks than the paper has. nice try." } : TRY_AGAIN;
}
