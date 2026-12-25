/** What can be wrong with a PDF. The keys are the database's. */
export const PROBLEMS = {
  wrong_file: "wrong file",
  missing_page: "missing page",
  blurry: "blurry",
  wrong_mark_scheme: "wrong mark scheme",
  other: "other",
} as const;
export type Problem = keyof typeof PROBLEMS;
export const NOTE_MAX = 500;
