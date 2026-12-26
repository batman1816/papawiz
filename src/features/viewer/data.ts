import "server-only";
import { cache } from "react";
import { getPaperFiles } from "@/features/library/data";
import { getAccount, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { MockRow } from "./mock";
import { viewerPaper, type PaperView, type ViewerPaper } from "./paper";

/** One paper for the viewer. Null: there is none this reader may see. */
export const getViewerPaper = cache(async (id: string): Promise<ViewerPaper | null | "failed"> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("paper_view", { p_file: id });
  if (error) return "failed";
  if (!data) return null;
  const view = data as PaperView;
  const [account, thresholds, last] = await Promise.all([
    view.me ? getAccount() : null,
    thresholdsPdf(view),
    // row level security only shows people their own
    view.me && view.paper_key
      ? supabase.from("mock_attempts").select("id, paper_key, started_at, minutes, total_marks, ended_at, end_reason, mark").eq("paper_key", view.paper_key).not("ended_at", "is", null).order("started_at", { ascending: false }).limit(1).maybeSingle()
      : null,
  ]);
  return viewerPaper(view, { staff: isStaff(account, ["admin", "content_editor"]), thresholds, lastMock: (last?.data as MockRow | null) ?? null });
});

/** The board's own grade boundaries PDF, for when nobody has typed the numbers in yet. */
async function thresholdsPdf({ file, paper_key, boundaries }: PaperView): Promise<string | null> {
  if (!paper_key || boundaries.length > 0 || !file.syllabus_id) return null;
  const files = await getPaperFiles(file.syllabus_id);
  return files?.find((f) => f.kind === "grade_thresholds" && f.year === file.year && f.series === file.series)?.id ?? null;
}
