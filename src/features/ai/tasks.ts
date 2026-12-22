/** The AI jobs the site does. Each can use its own model; a job with none saved uses the "generate" model. */
export const AI_TASKS = [
  {
    key: "solution",
    label: "worked solutions",
    hint: "writes the step-by-step answers in the teacher copy. use a strong reasoning model.",
    live: true,
    suggested: "nvidia/nemotron-3-ultra-550b-a55b:free",
  },
  {
    key: "generate",
    label: "new questions",
    hint: "writes new similar questions with answers and mark schemes. also the fallback for any job with no model.",
    live: true,
    suggested: "nvidia/nemotron-3-ultra-550b-a55b:free",
  },
  {
    key: "validate",
    label: "answer check",
    hint: "a second, different model that re-solves AI-made questions to catch wrong answers.",
    live: true,
    suggested: "nvidia/nemotron-3.5-super-vl:free",
  },
  {
    key: "grade",
    label: "marking student photos",
    hint: "reads photos of solved papers, so it must be a model that sees images.",
    live: true,
    suggested: "nvidia/nemotron-3.5-super-vl:free",
  },
] as const;

export type AiTask = (typeof AI_TASKS)[number]["key"];
export const AI_TASK_KEYS = AI_TASKS.map((t) => t.key) as unknown as [AiTask, ...AiTask[]];
