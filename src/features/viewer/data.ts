import "server-only";
import { cache } from "react";
import { allSyllabuses, getPaperFiles } from "@/features/library/data";
import type { LibraryFile } from "@/features/library/merge";
import { getAccount, getUser, isStaff } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";
import { viewerPaper, type FileRow, type ViewerPaper } from "./paper";

/** One paper for the viewer. Null: there is none this reader may see. */
export const getViewerPaper = cache(async (id: string): Promise<ViewerPaper | null | "failed"> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const [{ data, error }, catalog, user] = await Promise.all([supabase.rpc("library_file", { p_id: id }), getCatalog(), getUser()]);
  if (error) return "failed";
  if (!data) return null;
  const file = data as FileRow;
  const staff = user ? isStaff(await getAccount(), ["admin", "content_editor"]) : false;
  const subject = allSyllabuses(catalog).find((s) => s.id === file.syllabus_id) ?? null;
  let files: Array<Omit<LibraryFile, "file_name">> = [];
  if (file.syllabus_id && file.year) {
    // Students' list leaves hidden files out; editors may be checking one that is still hidden.
    files = staff
      ? ((await supabase.from("library_files").select("id, kind, year, series, paper_number, variant").eq("syllabus_id", file.syllabus_id).eq("year", file.year)).data ?? [])
      : ((await getPaperFiles(file.syllabus_id)) ?? []);
  }
  return viewerPaper(file, subject, files, staff);
});
