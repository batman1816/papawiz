export type SolutionsProgress = {
  state: "not_premium" | "not_configured" | "out_of_credits" | "working" | "done" | "error";
  message?: string;
  /** Past-paper questions in the paper. */
  total: number;
  /** Questions that already have a cached worked solution. */
  have: number;
  /** Questions with a figure: never sent to the model. */
  skippedFigure: number;
  /** Questions the model could not do (it said so, or failed twice). */
  failed: number;
  /** Questions still to do. total = have + skippedFigure + failed + remaining. */
  remaining: number;
  /** Credits left this month, or null when unlimited or unknown. */
  creditsLeft: number | null;
};
