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
    segments?: Array<{ page?: number; bbox?: number[]; w_pt?: number; h_pt?: number }>;
    number_x_pt?: number;
    [key: string]: unknown;
  } | null;
};

export type RenderPart = { id: string; label: string | null; marks: number | null; parent_id: string | null };

export type RenderItem = {
  position: number;
  question_id: string;
  part_ids: string[] | null;
  marks: number;
  locked: boolean;
  question_number: string | null;
  source: { year: number | null; series: string | null; paper: string | null; variant: string | null; component: string | null } | null;
  type: string | null;
  difficulty: string | null;
  assets: RenderAsset[];
  parts: RenderPart[];
  mark_scheme: Array<{ part_id: string | null; content: unknown; marks: number | null; guidance: unknown }>;
  answers: Array<{ part_id: string | null; type: string | null; value: string | null }>;
};

export type RenderData = {
  paper: {
    id: string;
    title: string;
    status: string;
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

/** The question's printable crop: a PDF asset (first `page_crop` if several). */
export function cropAsset(item: RenderItem): RenderAsset | null {
  const pdfs = item.assets.filter((a) => typeof a.path === "string" && a.path && (a.mime === "application/pdf" || a.path.toLowerCase().endsWith(".pdf")));
  return pdfs.find((a) => a.kind === "page_crop") ?? pdfs[0] ?? null;
}

/** Storage paths are ours, but check them before building a URL anyway. */
export function isSafeStoragePath(path: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,300}$/.test(path) && !path.includes("..") && !path.includes("//");
}
