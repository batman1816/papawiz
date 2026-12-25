/** What the builder page hands to the builder. */
export type BuilderSyllabus = { id: string; code: string; subject: string; qualification: string; board: string; questions: number };
export type BuilderNode = { id: string; parent_id: string | null; code: string | null; title: string; questions: number; depth: number };
export type BuilderSource = { year: number; sessionId: string; series: string | null; paper_number: string | null; variant: string | null; questions: number };
export type BuilderType = { id: string; name: string; questions: number; marks: number };
export type BuilderPool = { questions: number; marks: number; used: number };
export type Kind = "exam" | "worksheet";

/** random = we choose the questions, pick = the student ticks them, yearwise = one past paper opened by a link. */
export type Entry = "random" | "pick" | "yearwise";
