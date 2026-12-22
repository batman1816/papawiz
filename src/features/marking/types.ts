export type MarkingState = "working" | "done" | "error" | "not_premium" | "out_of_credits" | "not_configured";
export type MarkingPhase = "idle" | "reading" | "marking" | "finishing";

/** What every marking call hands back to the page. */
export type MarkingProgress = {
  state: MarkingState;
  message: string;
  phase: MarkingPhase;
  readDone: number;
  readTotal: number;
  markDone: number;
  markTotal: number;
  /** The photos still exist, so pressing "try again" can work. */
  canRetry: boolean;
};

export type SubmissionStatus = "uploading" | "marking" | "done" | "failed" | "expired";

export type ConsentBy = "adult_student" | "guardian_or_teacher";

export const CONSENT_LABELS: Record<ConsentBy, string> = {
  adult_student: "i'm 18 or older",
  guardian_or_teacher: "i'm the parent, guardian or teacher, or they said yes",
};
