"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { friendlyDbError, type ActionState } from "@/lib/action-state";
import { getAccount, isStaff } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";
import { allSyllabuses } from "./data";
import { DriveError, fileName, listFolder, parseDriveLink } from "./drive";
import { missingDetails, parsePaperName, SERIES } from "./parse-name";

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

function details(name: string, folders: readonly string[], codes: Map<string, string>) {
  const p = parsePaperName(name, folders);
  return { kind: p.kind, syllabus_id: (p.code && codes.get(p.code)) || null, year: p.year, series: p.series, paper_number: p.paper, variant: p.variant };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Reads a folder again: new PDFs come in, ones deleted in Drive go, details a person set stay. */
async function syncFolder(db: Db, driveId: string): Promise<string> {
  const [listing, codes] = await Promise.all([listFolder(driveId), codeMap()]);
  if (codes.size === 0) throw new DriveError("couldn't load the subject list. try again in a minute.");
  const { data: folder, error } = await db
    .from("library_folders")
    .upsert({ drive_id: driveId, name: listing.name.slice(0, 300), last_synced_at: new Date().toISOString(), last_found: listing.files.length }, { onConflict: "drive_id" })
    .select("id")
    .single();
  if (error) throw new DriveError(friendlyDbError(error, "couldn't save that folder. try again."));

  const known = new Map<string, { id: string; edited: boolean }>();
  for (let from = 0; ; from += 1000) {
    const { data, error: readError } = await db.from("library_files").select("id, drive_id, edited").eq("folder_id", folder.id).order("id").range(from, from + 999);
    if (readError) throw new DriveError("couldn't read the saved papers. try again.");
    for (const r of data) known.set(r.drive_id as string, { id: r.id, edited: r.edited });
    if (data.length < 1000) break;
  }

  const rows = listing.files
    .filter((f) => !known.get(f.id)?.edited)
    .map((f) => ({ provider: "gdrive", drive_id: f.id, folder_id: folder.id, file_name: f.name.slice(0, 300), ...details(f.name, f.folders, codes) }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error: saveError } = await db.from("library_files").upsert(rows.slice(i, i + 500), { onConflict: "drive_id" });
    if (saveError) throw new DriveError(friendlyDbError(saveError, "some papers couldn't be saved. press refresh to try again."));
  }

  let gone = 0;
  if (listing.complete) {
    const now = new Set(listing.files.map((f) => f.id));
    const ids = [...known].filter(([d]) => !now.has(d)).map(([, r]) => r.id);
    for (let i = 0; i < ids.length; i += 200) await db.from("library_files").delete().in("id", ids.slice(i, i + 200));
    gone = ids.length;
  }
  const unsure = rows.filter((r) => missingDetails(r).length > 0).length;
  const fresh = rows.filter((r) => !known.has(r.drive_id)).length;
  if (listing.files.length === 0) return `${listing.name}: no PDFs in there yet. add some in Drive, then press refresh.`;
  return [
    `${listing.name}: found ${plural(listing.files.length, "PDF")}, ${fresh} new.`,
    gone ? `${plural(gone, "paper")} no longer in Drive, removed here.` : "",
    unsure ? `${plural(unsure, "paper")} ${unsure === 1 ? "needs" : "need"} details from you before students can see ${unsure === 1 ? "it" : "them"}.` : "",
    listing.complete ? "" : "the folder is very big, so part of it wasn't read. add its sub-folders one by one to get the rest.",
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
        done.push(await syncFolder(db, link!.id));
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
    const message = await syncFolder(db, data.drive_id);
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
