"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { parseGrades } from "@/features/viewer/grades";
import { friendlyDbError, type ActionState } from "@/lib/action-state";
import { getAccount, isStaff } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";
import { allSyllabuses } from "./data";
import { DriveError, fileName, listFolder, parseDriveLink } from "./drive";
import { paperKey, sessionKey } from "./merge";
import { missingDetails, SERIES } from "./parse-name";
import { details, syncFolder } from "./sync";

type Db = Awaited<ReturnType<typeof createClient>>;
const NOT_YOU = "that's for papawiz editors only.";
const KINDS = ["question_paper", "mark_scheme", "insert", "examiner_report", "grade_thresholds", "other"] as const;
const uuid = z.string().uuid();

async function editor(): Promise<Db | null> {
  return isStaff(await getAccount(), ["admin", "content_editor"]) ? createClient() : null;
}

function refresh() {
  updateTag("library");
  revalidatePath("/admin/papers");
  revalidatePath("/past-papers", "layout");
}

async function codeMap(): Promise<Map<string, string>> {
  return new Map(allSyllabuses(await getCatalog()).map((s) => [s.code, s.id]));
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Adds or refreshes a folder now. The automatic check (supabase/functions/sync-drive) does the same on its own. */
async function refreshFolder(db: Db, driveId: string): Promise<string> {
  // subject folders of a big collection have an entry of their own, and the automatic check goes through them
  const { data: others, error: failed } = await db.from("library_folders").select("drive_id").neq("drive_id", driveId);
  if (failed) throw new DriveError("couldn't load the folder list. try again in a minute.");
  const [listing, codes] = await Promise.all([listFolder(driveId, { skip: others.map((f) => f.drive_id as string) }), codeMap()]);
  if (codes.size === 0) throw new DriveError("couldn't load the subject list. try again in a minute.");
  const { data: folder, error } = await db
    .from("library_folders")
    // not read to the end: no date, so the automatic check takes it next
    .upsert({ drive_id: driveId, name: listing.name.slice(0, 300), last_synced_at: listing.complete ? new Date().toISOString() : null, last_found: listing.files.length }, { onConflict: "drive_id" })
    .select("id, drive_id")
    .single();
  if (error) throw new DriveError(friendlyDbError(error, "couldn't save that folder. try again."));
  const r = await syncFolder(db, folder, codes, { listing }).catch(() => {
    throw new DriveError("some papers couldn't be saved. press refresh to try again.");
  });
  const notPdf = r.others.length ? `${plural(r.others.length, "file")} ${r.others.length === 1 ? "isn't a PDF" : "aren't PDFs"}, so students can't open ${r.others.length === 1 ? "it" : "them"} (${r.others[0]!.slice(0, 60)}).` : "";
  if (r.found === 0 && r.complete) return `${r.name}: no PDFs in there yet. add some in Drive and they show up here on their own. ${notPdf}`.trim();
  const unsure = r.unsure.length;
  return [
    `${r.name}: found ${plural(r.found, "PDF")}, ${r.added} new.`,
    r.copies ? `${r.copies} second ${r.copies === 1 ? "copy" : "copies"} left out.` : "",
    notPdf,
    r.removed ? `${plural(r.removed, "paper")} no longer in Drive, removed here.` : "",
    unsure ? `${plural(unsure, "paper")} ${unsure === 1 ? "needs" : "need"} details from you before students can see ${unsure === 1 ? "it" : "them"}.` : "",
    r.complete ? "" : "part of it wasn't read yet. the automatic check goes on with it within 10 minutes.",
  ].filter(Boolean).join(" ");
}

export async function addDriveAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const text = String(form.get("links") ?? "");
  const values = { links: text };
  const lines = text.split(/\s+/).filter(Boolean);
  if (lines.length === 0) return { error: "paste a Google Drive link first." };
  if (lines.length > 20) return { error: "20 links at a time is the most.", values };
  const links = lines.map(parseDriveLink);
  if (links.some((l) => !l)) return { error: "one of those isn't a Google Drive link. it should start with https://drive.google.com/", values };

  const done: string[] = [];
  try {
    for (const link of links) {
      if (link!.type === "folder") {
        done.push(await refreshFolder(db, link!.id));
        continue;
      }
      const name = (await fileName(link!.id)).slice(0, 300);
      const row = { provider: "gdrive", drive_id: link!.id, file_name: name, ...details(name, [], await codeMap()) };
      const { error } = await db.from("library_files").upsert(row, { onConflict: "drive_id", ignoreDuplicates: true });
      if (error) return { error: friendlyDbError(error, "couldn't save that paper. try again."), values };
      done.push(missingDetails(row).length ? `${name}: added. fill in its details below.` : `${name}: added.`);
    }
  } catch (e) {
    refresh();
    if (e instanceof DriveError) return { error: [...done, e.message].join(" "), values };
    throw e;
  }
  refresh();
  return { message: done.join(" ") };
}

export async function syncFolderAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "that folder is gone. refresh the page." };
  const { data } = await db.from("library_folders").select("drive_id").eq("id", id.data).maybeSingle();
  if (!data) return { error: "that folder is gone. refresh the page." };
  try {
    const message = await refreshFolder(db, data.drive_id);
    refresh();
    return { message };
  } catch (e) {
    if (e instanceof DriveError) return { error: e.message };
    throw e;
  }
}

export async function removeFolderAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "that folder is gone. refresh the page." };
  const { error } = await db.from("library_folders").delete().eq("id", id.data);
  if (error) return { error: friendlyDbError(error) };
  refresh();
  return { message: "removed from papawiz. your files in Drive are untouched." };
}

const fileSchema = z.object({
  id: uuid,
  syllabus_id: uuid.or(z.literal("")).transform((v) => v || null),
  year: z.string().trim().regex(/^(19[89]\d|20\d{2})?$/, "the year should look like 2023.").transform((v) => (v ? Number(v) : null)),
  series: z.enum(SERIES as unknown as [string, ...string[]]).or(z.literal("")).transform((v) => v || null),
  kind: z.enum(KINDS),
  paper_number: z.string().trim().max(12, "that paper number is too long.").transform((v) => v.toUpperCase() || null),
  variant: z.string().trim().max(6, "that variant is too long.").transform((v) => v.toUpperCase() || null),
  hidden: z.boolean(),
});

export async function saveFileAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const text = (k: string) => String(form.get(k) ?? "");
  const parsed = fileSchema.safeParse({
    id: text("id"), syllabus_id: text("syllabus_id"), year: text("year"), series: text("series"), kind: text("kind"),
    paper_number: text("paper_number"), variant: text("variant"), hidden: form.get("hidden") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "check the details and try again." };
  const { id, ...row } = parsed.data;
  const { data, error } = await db.from("library_files").update({ ...row, edited: true }).eq("id", id).select("id");
  if (error || !data?.length) return { error: friendlyDbError(error, "couldn't save that. try again.") };
  refresh();
  const missing = missingDetails(row);
  if (missing.length) return { message: `saved. still needs: ${missing.join(", ")}.` };
  return { message: row.hidden ? "saved. hidden from students." : "saved. students can see it." };
}

const gradesSchema = z.object({
  id: uuid,
  scope: z.enum(["paper", "combined"]),
  max: z.string().trim().regex(/^[1-9]\d{0,3}$/, "type the max mark, like 80.").transform(Number).refine((n) => n <= 2000, "that max mark is too high."),
  grades: z.string().max(600, "that's too long. just the grades and their lowest marks."),
  option: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{0,8}$/, "the option code should look like BX."),
  papers: z.string().trim().toUpperCase().max(200).transform((v) => [...new Set(v.split(/[\s,;]+/).filter(Boolean))]),
});

/** Official grade boundaries, typed in from the board's own list: for one paper, or for all papers of the subject together. */
export async function saveGradesAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const text = (k: string) => String(form.get(k) ?? "");
  const parsed = gradesSchema.safeParse({ id: text("id"), scope: text("scope"), max: text("max"), grades: text("grades"), option: text("option"), papers: text("papers") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "check the numbers and try again." };
  const { id, scope, max, option, papers } = parsed.data;
  const grades = parseGrades(parsed.data.grades, max);
  if (typeof grades === "string") return { error: grades };
  const [{ data: file }, catalog] = await Promise.all([db.from("library_files").select("syllabus_id, year, series, paper_number, variant").eq("id", id).maybeSingle(), getCatalog()]);
  const code = allSyllabuses(catalog).find((s) => s.id === file?.syllabus_id)?.code;
  if (!file || !code || !file.year || !file.series || !file.paper_number) return { error: "fill in and save this paper's details first." };
  const combined = scope === "combined";
  const row = {
    scope, max_mark: max, grades,
    applies_to: combined ? sessionKey(code, file.year, file.series) : paperKey(code, file.year, file.series, file.paper_number, file.variant),
    option_code: combined ? option : "",
    papers: combined && papers.length ? papers : null,
  };
  const { error } = await db.from("grade_boundaries").upsert(row, { onConflict: "applies_to,option_code" });
  if (error) return { error: friendlyDbError(error, "couldn't save those. check the numbers and try again.") };
  revalidatePath("/admin/papers");
  return { message: `saved: ${grades.map((g) => `${g.grade} ${g.min}`).join(", ")}, out of ${max}.` };
}

const number = (max: number, what: string) => z.string().trim().regex(/^(|[1-9]\d{0,3})$/, `type the ${what} as a number, or leave it empty.`).transform((v) => (v ? Number(v) : null)).refine((n) => n === null || n <= max, `the ${what} can't be more than ${max}.`);
const factsSchema = z.object({ id: uuid, minutes: number(600, "minutes"), marks: number(1000, "total marks") });

/** The time and total marks of one paper, for mocks. Empty: use what the question bank knows. */
export async function saveFactsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const parsed = factsSchema.safeParse({ id: form.get("id"), minutes: form.get("minutes"), marks: form.get("marks") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "check the numbers and try again." };
  const { id, minutes, marks } = parsed.data;
  const [{ data: file }, catalog] = await Promise.all([db.from("library_files").select("syllabus_id, year, series, paper_number, variant").eq("id", id).maybeSingle(), getCatalog()]);
  const code = allSyllabuses(catalog).find((s) => s.id === file?.syllabus_id)?.code;
  if (!file || !code || !file.year || !file.series || !file.paper_number) return { error: "fill in and save this paper's details first." };
  const key = paperKey(code, file.year, file.series, file.paper_number, file.variant);
  const { error } = minutes || marks
    ? await db.from("paper_facts").upsert({ paper_key: key, duration_minutes: minutes, total_marks: marks }, { onConflict: "paper_key" })
    : await db.from("paper_facts").delete().eq("paper_key", key);
  if (error) return { error: friendlyDbError(error, "couldn't save those. try again.") };
  revalidatePath("/admin/papers");
  return { message: minutes || marks ? "saved." : "cleared. mocks use what the question bank knows." };
}

export async function removeGradesAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "those are gone. refresh the page." };
  const { error } = await db.from("grade_boundaries").delete().eq("id", id.data);
  if (error) return { error: friendlyDbError(error) };
  revalidatePath("/admin/papers");
  return { message: "removed." };
}

export async function removeFileAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "that paper is gone. refresh the page." };
  const { data, error } = await db.from("library_files").delete().eq("id", id.data).select("storage_path");
  if (error) return { error: friendlyDbError(error) };
  const path = data?.[0]?.storage_path;
  if (path) await db.storage.from("past-papers").remove([path]);
  refresh();
  return { message: "removed." };
}

export async function setLibraryOpenAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const on = form.get("on") === "true";
  const { error } = await db.rpc("set_library_open", { p_on: on });
  if (error) return { error: friendlyDbError(error) };
  refresh();
  return { message: on ? "original PDFs are showing." : "every original PDF is hidden." };
}

/** After the browser has put PDFs in our storage: add them to the list. */
export async function registerUploadsAction(files: Array<{ path: string; name: string }>): Promise<ActionState> {
  const db = await editor();
  if (!db) return { error: NOT_YOU };
  const parsed = z.array(z.object({ path: z.string().regex(/^[0-9a-f-]{36}\.pdf$/), name: z.string().min(1).max(300) })).min(1).max(50).safeParse(files);
  if (!parsed.success) return { error: "those uploads don't look right. try again." };
  const codes = await codeMap();
  const rows = parsed.data.map((f) => ({ provider: "supabase", storage_path: f.path, file_name: f.name, ...details(f.name, [], codes) }));
  const { error } = await db.from("library_files").insert(rows);
  if (error) {
    await db.storage.from("past-papers").remove(parsed.data.map((f) => f.path));
    return { error: friendlyDbError(error, "couldn't save those papers. try again.") };
  }
  refresh();
  const unsure = rows.filter((r) => missingDetails(r).length > 0).length;
  return { message: `${plural(rows.length, "paper")} added.${unsure ? ` ${unsure} ${unsure === 1 ? "needs" : "need"} details from you below.` : ""}` };
}
