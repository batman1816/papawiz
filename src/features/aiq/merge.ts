/**
 * Keeps AI questions untouched when the exam engine reshuffles a paper. The engine only knows past-paper questions, so
 * after a swap or a reroll the AI items are put back where they were (or as near as the new length allows) and the
 * engine's questions fill the other places in order.
 */

export type PaperSlot = { questionId: string | null; aiQuestionId: string | null; locked: boolean; marksOverride: number | null };

export const isAi = (s: Pick<PaperSlot, "aiQuestionId">) => s.aiQuestionId !== null;

/** `before`: the paper's items in order. `pastNow`: the past-paper items wanted now, in order (already carrying their own lock and marks). */
export function mergeAiItems(before: readonly PaperSlot[], pastNow: readonly PaperSlot[]): PaperSlot[] {
  const ai = before.map((s, i) => ({ s, i })).filter((x) => isAi(x.s));
  const total = ai.length + pastNow.length;
  const out: Array<PaperSlot | null> = Array.from({ length: total }, () => null);
  for (const { s, i } of ai) {
    let at = Math.min(i, total - 1);
    while (at < total && out[at]) at++;
    if (at >= total) {
      at = Math.min(i, total - 1);
      while (at >= 0 && out[at]) at--;
    }
    out[at] = s;
  }
  let next = 0;
  for (let i = 0; i < total; i++) {
    if (!out[i]) out[i] = pastNow[next++]!;
  }
  return out as PaperSlot[];
}

/** One key per item, whichever kind it is. */
export const slotKey = (s: Pick<PaperSlot, "questionId" | "aiQuestionId">): string => (s.aiQuestionId ? `ai:${s.aiQuestionId}` : `q:${s.questionId}`);

/** What save_paper takes for each item: past-paper and AI items both go through, with lock and re-mark kept. */
export function toSaveItems(slots: readonly PaperSlot[]) {
  return slots.map((s) => ({
    ...(s.aiQuestionId ? { ai_question_id: s.aiQuestionId } : { question_id: s.questionId }),
    locked: s.locked,
    marks_override: s.marksOverride,
  }));
}
