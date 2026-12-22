import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { AiCredits } from "./tools";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The caller's AI credits (rpc ai_credits). Cached for one render; null if signed out or the call fails. */
export const getAiCredits = cache(async (): Promise<AiCredits | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("ai_credits");
    if (error || !data || typeof data !== "object") return null;
    const d = data as Record<string, unknown>;
    return { limit: num(d.limit), used: num(d.used) ?? 0, staff: d.staff === true, left: num(d.left), today_left: num(d.today_left) };
  } catch {
    return null;
  }
});
