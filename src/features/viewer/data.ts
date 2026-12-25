import "server-only";
import { cache } from "react";
import { getPaperFiles } from "@/features/library/data";
import { getAccount, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { viewerPaper, type PaperView, type ViewerPaper } from "./paper";

/** One paper for the viewer. Null: there is none this reader may see. */
export const getViewerPaper = cache(async (id: string): Promise<ViewerPaper | null | "failed"> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("paper_view", { p_file: id });
  if (error) return "failed";
  if (!data) return null;
  const view = data as PaperView;
  const [account, thresholds] = await Promise.all([view.me ? getAccount() : null, thresholdsPdf(view)]);
  return viewerPaper(view, { staff: isStaff(account, ["admin", "content_editor"]), thresholds });
});

/** The board's own grade boundaries PDF, for when nobody has typed the numbers in yet. */
async function thresholdsPdf({ file, paper_key, boundaries }: PaperView): Promise<string | null> {
  if (!paper_key || boundaries.length > 0 || !file.syllabus_id) return null;
  const files = await getPaperFiles(file.syllabus_id);
  return files?.find((f) => f.kind === "grade_thresholds" && f.year === file.year && f.series === file.series)?.id ?? null;
}
