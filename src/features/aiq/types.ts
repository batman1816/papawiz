/** What the AI question maker hands to the screens. Plain data: safe to send to the browser. */

export type AiqValidation = "passed" | "flagged" | "unverifiable" | "failed";

export type AiqPart = { label: string; text: string; marks: number };
export type AiqAnswer = { part: string | null; text: string };
export type AiqSchemeEntry = { part: string | null; text: string; marks: number };

export type AiqQuestion = {
  id: string;
  stem: string;
  parts: AiqPart[];
  totalMarks: number;
  answers: AiqAnswer[];
  markScheme: AiqSchemeEntry[];
  /** AI worked solution steps, when there is one (kept for the teacher copy). */
  solution: { steps: Array<{ part: string | null; text: string }>; final: Array<{ part: string | null; text: string }> } | null;
  validation: AiqValidation;
  /** One short sentence about the check, or null. */
  validationNote: string | null;
  difficulty: "same" | "easier" | "harder";
  /** "0580 · May/Jun 2023 · paper 4 · Q5": the past-paper question it was made from. */
  basedOn: string | null;
};

/** A question in the user's list: the question plus where it belongs. */
export type AiqListItem = AiqQuestion & {
  createdAt: string;
  subject: string | null;
  syllabusCode: string | null;
  syllabusVersionId: string | null;
  board: string | null;
  inPapers: Array<{ id: string; title: string }>;
};

export type RemakeState = "done" | "error" | "refused" | "not_premium" | "out_of_credits" | "not_configured";

export type RemakeOutcome = {
  state: RemakeState;
  message: string;
  questions: AiqQuestion[];
  creditsLeft: number | null;
};

export type SimpleResult = { ok: true; message?: string } | { ok: false; message: string };

export const CHECK_LABEL: Record<AiqValidation, string> = {
  passed: "checked ✓",
  flagged: "needs a look",
  unverifiable: "not checked",
  failed: "needs a look",
};

export const CHECK_EXPLAIN: Record<AiqValidation, string> = {
  passed: "a second ai solved it on its own and got the same answers. it can still be wrong, so skim it.",
  flagged: "a second ai got a different answer. read the question and its answer before you use it.",
  unverifiable: "nobody has checked the answers yet (or you edited it). solve it yourself before you use it.",
  failed: "the check failed. read the question and its answer before you use it.",
};

export const AI_CAN_BE_WRONG = "ai can be wrong. read every question and its answer before you give it to students.";

/** What the tool does, for people who don't have it yet. */
export const AIQ_POINTS = [
  "new numbers and words, same skill, with answers and a mark scheme",
  "you choose the marks and how hard it is",
  "a second AI marks the first one's homework. if they disagree, we tell you",
  "put them in your papers and worksheets, always labelled AI-made",
];
