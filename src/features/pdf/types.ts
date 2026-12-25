/** Shape of `rpc/paper_render_data` (supabase/migrations/..._production_layer.sql). */

export type RenderAsset = {
  path: string;
  kind: string | null;
  mime: string | null;
  part_id: string | null;
  page: number | null;
  bbox: number[] | null;
  width: number | null;
  height: number | null;
  meta: {
    segments?: Array<{ page?: number; bbox?: number[]; w_pt?: number; h_pt?: number; [key: string]: unknown }>;
    number_x_pt?: number;
    [key: string]: unknown;
  } | null;
};

export type RenderPart = { id: string; label: string | null; marks: number | null; parent_id: string | null };

/** An AI worked solution (paper_render_data, premium viewers only). Treated as untrusted: see solution.ts. */
export type RenderSolution = {
  v?: number;
  steps: Array<{ part: string | null; text: string }>;
  final: Array<{ part: string | null; text: string }>;
  notes?: string | null;
};

/** An AI-made question as paper_render_data hands it over (`item.ai`). Untrusted JSON: ./ai-item.ts reads it safely. */
export type RenderAi = {
  id?: string;
  /** {"v":1,"stem":"...","parts":[{"label":"a","text":"...","marks":2}],"based_on":"..."} */
  content?: unknown;
  /** {"v":1,"entries":[{"part":"a"|null,"text":"..."}]} */
  answers?: unknown;
  /** {"v":1,"entries":[{"part":"a"|null,"text":"...","marks":2}]} */
  mark_scheme?: unknown;
  /** Same shape as RenderSolution. */
  worked_solution?: unknown;
  validation_status?: string | null;
  source_question_id?: string | null;
};

export type RenderItem = {
  position: number;
  /** Null for an AI-made question: it has `ai` instead and no crop, parts or board mark scheme. */
  question_id: string | null;
  ai_question_id?: string | null;
  ai?: RenderAi | null;
  part_ids: string[] | null;
  /** Effective marks: the teacher's override when set, else the board's. */
  marks: number;
  /** What the exam board gave this question. Absent on old data. */
  natural_marks?: number | null;
  /** The teacher's re-mark, or null. */
  marks_override?: number | null;
  locked: boolean;
  question_number: string | null;
  source: { year: number | null; series: string | null; paper: string | null; variant: string | null; component: string | null } | null;
  type: string | null;
  difficulty: string | null;
  /** Asks for a drawing, graph or construction: its blank space is never trimmed. Absent on old data. */
  drawing?: boolean | null;
  assets: RenderAsset[];
  parts: RenderPart[];
  mark_scheme: Array<{ part_id: string | null; content: unknown; marks: number | null; guidance: unknown }>;
  answers: Array<{ part_id: string | null; type: string | null; value: string | null }>;
  /** AI worked solution, or null / absent when there is none (or the viewer is not premium). */
  solution?: RenderSolution | null;
};

export type RenderData = {
  paper: {
    id: string;
    title: string;
    status: string;
    /** 'exam' (default) or 'worksheet'. Absent on old data. */
    kind?: "exam" | "worksheet" | null;
    total_marks: number;
    target_marks: number | null;
    duration_minutes: number | null;
    instructions: unknown;
    created_at: string;
    user_id: string;
    request: Record<string, unknown> | null;
  };
  syllabus: {
    code: string;
    title: string;
    subject: string;
    qualification: string;
    board: string;
    board_short: string | null;
    version: string | null;
  } | null;
  items: RenderItem[];
};

export const PDF_COPIES = ["student", "teacher", "markscheme"] as const;
export type PdfCopy = (typeof PDF_COPIES)[number];

/** `?copy=` value to a copy: missing means student, anything unknown is null (bad request). */
export function parsePdfCopy(value: string | null | undefined): PdfCopy | null {
  if (value === null || value === undefined || value === "") return "student";
  return (PDF_COPIES as readonly string[]).includes(value) ? (value as PdfCopy) : null;
}

export function paperKind(data: RenderData): "exam" | "worksheet" {
  return data.paper.kind === "worksheet" ? "worksheet" : "exam";
}

/** True when the teacher set marks that differ from the board's. */
export function isRemarked(item: RenderItem): boolean {
  const o = item.marks_override;
  const n = item.natural_marks;
  return typeof o === "number" && Number.isFinite(o) && typeof n === "number" && Number.isFinite(n) && o !== n;
}

/** Total of the effective marks (what the paper is really worth). */
export function totalMarks(data: RenderData): number {
  return data.items.reduce((a, i) => a + (Number.isFinite(i.marks) ? i.marks : 0), 0);
}

export function marksLabel(n: number): string {
  return `${n} mark${n === 1 ? "" : "s"}`;
}

/** The question's printable crop: a PDF asset (first `page_crop` if several). */
export function cropAsset(item: RenderItem): RenderAsset | null {
  const pdfs = item.assets.filter((a) => a.kind !== "mark_scheme_crop" && typeof a.path === "string" && a.path && (a.mime === "application/pdf" || a.path.toLowerCase().endsWith(".pdf")));
  return pdfs.find((a) => a.kind === "page_crop") ?? pdfs[0] ?? null;
}

/** Storage paths are ours, but check them before building a URL anyway. */
export function isSafeStoragePath(path: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,300}$/.test(path) && !path.includes("..") && !path.includes("//");
}
