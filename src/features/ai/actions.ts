"use server";

import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { getProvider, aiEnvStatus } from "@/services/ai";
import { generateSolutions, progressFromError, solutionsStatus, type EngineDeps } from "./engine";
import { supabaseStore } from "./store";
import type { SolutionsProgress } from "./types";

export type { SolutionsProgress } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SIGNED_OUT: SolutionsProgress = {
  state: "error",
  message: "your session ran out. sign in again, then retry.",
  total: 0,
  have: 0,
  skippedFigure: 0,
  failed: 0,
  remaining: 0,
  creditsLeft: null,
};

/** Signed in and a valid id; everything else (premium, credits, who owns the paper) is checked by the database. */
async function deps(paperId: string): Promise<{ ok: true; deps: EngineDeps } | { ok: false; progress: SolutionsProgress }> {
  const user = await getUser();
  if (!user) return { ok: false, progress: SIGNED_OUT };
  if (typeof paperId !== "string" || !UUID.test(paperId)) {
    return { ok: false, progress: progressFromError({ code: "P0002", message: "paper not found" }) };
  }
  const supabase = await createClient();
  return {
    ok: true,
    deps: {
      store: supabaseStore(supabase),
      getProvider: (model) => getProvider({ model }),
      isConfigured: () => aiEnvStatus().keySet,
    },
  };
}

/** Where a paper's worked solutions stand. Reads only: no AI calls, no credits. */
export async function solutionsStatusAction(paperId: string): Promise<SolutionsProgress> {
  const d = await deps(paperId);
  return d.ok ? solutionsStatus(d.deps, paperId) : d.progress;
}

/**
 * Writes worked solutions for up to 6 not-yet-solved questions of the caller's paper (2 at a time, 120 s budget).
 * Returns 'working' while more are left (call it again), 'done' when none are. Solutions are cached once per
 * question for everybody, so each question costs one AI call ever. The paper must be the caller's own.
 */
export async function generateSolutionsAction(paperId: string): Promise<SolutionsProgress> {
  const d = await deps(paperId);
  return d.ok ? generateSolutions(d.deps, paperId) : d.progress;
}
