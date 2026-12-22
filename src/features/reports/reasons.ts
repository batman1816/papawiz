/** Why a question is being reported. The keys are the ones the database accepts (question_reports_reasons). */
export const REASONS = [
  { key: "wrong_marks", label: "wrong marks", emoji: "🔢" },
  { key: "picture_cut_off", label: "picture cut off", emoji: "✂️" },
  { key: "wrong_mark_scheme", label: "wrong mark scheme", emoji: "📋" },
  { key: "wrong_topic", label: "wrong topic", emoji: "🏷️" },
  { key: "text_unreadable", label: "text unreadable", emoji: "🔍" },
  { key: "ai_answer_wrong", label: "ai answer wrong", emoji: "🤖" },
  { key: "other", label: "something else", emoji: "💬" },
] as const;

export type ReasonKey = (typeof REASONS)[number]["key"];
export const REASON_KEYS = REASONS.map((r) => r.key) as [ReasonKey, ...ReasonKey[]];
export const NOTE_MAX = 500;

export function reasonLabel(key: string): string {
  return REASONS.find((r) => r.key === key)?.label ?? key.replace(/_/g, " ");
}
