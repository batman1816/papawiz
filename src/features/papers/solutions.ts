/**
 * Client-side logic of the "worked solutions (AI)" panel: the generate loop and the wording of each
 * state. Pure (the server actions are passed in), so it is unit-tested without React.
 */
import type { SolutionsProgress } from "@/features/ai/actions";

export type { SolutionsProgress };

/** Questions we can solve from their text (diagram questions are skipped). */
export const solvable = (p: SolutionsProgress) => Math.max(0, p.total - p.skippedFigure);

/** Percent done of the solvable questions, 0..100. */
export function percentDone(p: SolutionsProgress): number {
  const n = solvable(p);
  return n === 0 ? 0 : Math.max(0, Math.min(100, Math.round((p.have / n) * 100)));
}

export function progressLabel(p: SolutionsProgress): string {
  return `${p.have} of ${solvable(p)} done`;
}

export function skippedLabel(n: number): string {
  return `${n} question${n === 1 ? " has" : "s have"} a diagram or figure, so the AI can't solve ${n === 1 ? "it" : "them"} from text. ${n === 1 ? "it'll" : "they'll"} just have the mark scheme.`;
}

export const MESSAGES = {
  notConfigured: "AI isn't switched on yet. the site owner needs to add a key.",
  outOfCredits: "this month's AI credits are used up. they top up next month.",
  upsell: "worked solutions are a premium thing: the AI writes step-by-step answers under every mark scheme on your teacher copy.",
  stalled: "that stopped making progress. try again in a minute.",
} as const;

const failed = (message: string, last?: SolutionsProgress | null): SolutionsProgress => ({
  total: last?.total ?? 0,
  have: last?.have ?? 0,
  skippedFigure: last?.skippedFigure ?? 0,
  failed: last?.failed ?? 0,
  remaining: last?.remaining ?? 0,
  creditsLeft: last?.creditsLeft ?? null,
  state: "error",
  message,
});

export type GenerationResult = { last: SolutionsProgress | null; cancelled: boolean };

/**
 * Call `generate` while the server says it is still working. `onProgress` gets every reply;
 * cancelling is checked between calls (a call in flight finishes). Never throws: a thrown action
 * becomes an `error` state. Stops if several calls in a row change nothing, so it can't spin.
 */
export async function runGeneration(opts: {
  generate: () => Promise<SolutionsProgress>;
  onProgress: (p: SolutionsProgress) => void;
  isCancelled: () => boolean;
  maxCalls?: number;
}): Promise<GenerationResult> {
  const max = opts.maxCalls ?? 80;
  let last: SolutionsProgress | null = null;
  let still = 0;
  for (let i = 0; i < max; i++) {
    let p: SolutionsProgress;
    try {
      p = await opts.generate();
    } catch {
      p = failed("couldn't reach the server. check your connection and try again.", last);
    }
    still = last && p.have === last.have && p.failed === last.failed && p.remaining === last.remaining ? still + 1 : 0;
    last = p;
    opts.onProgress(p);
    if (p.state !== "working") return { last, cancelled: false };
    if (still >= 3) {
      last = failed(MESSAGES.stalled, p);
      opts.onProgress(last);
      return { last, cancelled: false };
    }
    if (opts.isCancelled()) return { last, cancelled: true };
  }
  return { last, cancelled: false };
}
