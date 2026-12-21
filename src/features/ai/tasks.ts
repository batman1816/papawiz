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
    hint: "writes new similar questions with answers and mark schemes. coming next. also the fallback for any job with no model.",
    live: false,
    suggested: "z-ai/glm-5.3:free",
  },
  {
    key: "validate",
    label: "answer check",
    hint: "a second, different model that re-solves AI-made questions to catch wrong answers. coming next.",
    live: false,
    suggested: "google/gemma-4-31b-it:free",
  },
  {
    key: "grade",
    label: "marking student photos",
    hint: "reads photos of solved papers, so it must be a model that sees images. coming later.",
    live: false,
    suggested: "nvidia/nemotron-3.5-super-vl:free",
  },
] as const;

export type AiTask = (typeof AI_TASKS)[number]["key"];
export const AI_TASK_KEYS = AI_TASKS.map((t) => t.key) as unknown as [AiTask, ...AiTask[]];
