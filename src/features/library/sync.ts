/**
 * One look at a Google Drive folder: new PDFs come in, ones deleted in Drive go, details a person set stay.
 * Shared by the refresh button and the automatic check (supabase/functions/sync-drive), which is why the imports
 * carry their file endings: Deno needs them.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { type DriveListing, listFolder, type Pending } from "./drive.ts";
import { type FileKind, missingDetails, parsePaperName, tidyName } from "./parse-name.ts";

export type Details = { kind: FileKind; syllabus_id: string | null; year: number | null; series: string | null; paper_number: string | null; variant: string | null };
export type KnownFile = Details & { id: string; drive_id: string; edited: boolean; file_name: string };
type NewFile = Details & { drive_id: string; file_name: string };
type Folder = { id: string; drive_id: string };
export type SyncResult = {
  name: string; found: number; added: number; removed: number; kept: number; unsure: string[]; complete: boolean;
  /** The same paper a second time, left out. */
  copies: number;
  /** Files that aren't PDFs. */
  others: string[];
  /** Folders for the next look, when this one ran out of time. */
  rest: Pending[];
};

const DAY = 24 * 60 * 60 * 1000;

/** Pearson's code for Bangla is 4BA0. Our subject list has it as 4BN1, a code that Pearson doesn't use. */
export const OUR_CODE: Record<string, string> = { "4BA0": "4BN1" };

export function details(name: string, folders: readonly string[], codes: ReadonlyMap<string, string>): Details {
  const p = parsePaperName(name, folders);
  return { kind: p.kind, syllabus_id: (p.code && (codes.get(p.code) ?? codes.get(OUR_CODE[p.code] ?? ""))) || null, year: p.year, series: p.series, paper_number: p.paper, variant: p.variant };
}

/** What has to change so our list matches the folder. Only new and changed files are written. */
export function planSync(listing: DriveListing, known: readonly KnownFile[], codes: ReadonlyMap<string, string>) {
  const before = new Map(known.map((k) => [k.drive_id, k]));
  const now = new Map<string, NewFile>();
  // "x (1).pdf" next to "x.pdf", or one paper in two folders: the file we have already stays, else the shortest name.
  // Only when the name itself says which paper it is, because two files called "mark scheme.pdf" are two mark schemes.
  const papers = new Set<string>();
  let copies = 0;
  for (const f of [...listing.files].sort((a, b) => Number(before.has(b.id)) - Number(before.has(a.id)) || a.name.length - b.name.length)) {
    const d = details(f.name, f.folders, codes);
    if (d.syllabus_id && d.year && d.series && d.paper_number) {
      const key = `${tidyName(f.name).toLowerCase()}|${Object.values(d).join("|")}`;
      if (papers.has(key) && !before.get(f.id)?.edited && parsePaperName(f.name).paper) {
        copies++;
        continue;
      }
      papers.add(key);
    }
    now.set(f.id, { drive_id: f.id, file_name: f.name.slice(0, 300), ...d });
  }
  const save = [...now.values()].filter((f) => {
    const old = before.get(f.drive_id);
    return !old || (!old.edited && (Object.keys(f) as (keyof NewFile)[]).some((k) => old[k] !== f[k]));
  });
  return {
    save,
    added: save.filter((f) => !before.has(f.drive_id)).length,
    // a folder that was only partly read says nothing about what is missing
    gone: listing.complete ? known.filter((k) => !now.has(k.drive_id)).map((k) => k.id) : [],
    copies,
    unsure: [...now.values()].filter((f) => !before.get(f.drive_id)?.edited && missingDetails(f).length > 0).map((f) => f.file_name),
  };
}

/** A big part of the folder missing at once is more likely a hiccup at Google than someone deleting papers. */
export const looksWrong = (gone: number, known: number) => gone > 0 && (gone === known || (gone > 10 && gone > known * 0.3));

/**
 * `suspectSince`: when the automatic check first saw a big part of the folder missing. It removes them after a day of
 * that. Left out (a person pressed refresh), they are removed at once.
 */
export async function syncFolder(
  db: SupabaseClient,
  folder: Folder,
  codes: ReadonlyMap<string, string>,
  opts: { listing?: DriveListing; maxFolders?: number; budgetMs?: number; from?: readonly Pending[]; careful?: { suspectSince: number | null; now: number } } = {},
): Promise<SyncResult> {
  const listing = opts.listing ?? (await listFolder(folder.drive_id, opts));
  const known: KnownFile[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("library_files")
      .select("id, drive_id, edited, file_name, kind, syllabus_id, year, series, paper_number, variant")
      .eq("folder_id", folder.id)
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    known.push(...(data as KnownFile[]));
    if (data.length < 1000) break;
  }

  const plan = planSync(listing, known, codes);
  for (let i = 0; i < plan.save.length; i += 500) {
    const rows = plan.save.slice(i, i + 500).map((f) => ({ ...f, provider: "gdrive", folder_id: folder.id }));
    const { error } = await db.from("library_files").upsert(rows, { onConflict: "drive_id" });
    if (error) throw error;
  }

  const wait = opts.careful && looksWrong(plan.gone.length, known.length) && opts.careful.now - (opts.careful.suspectSince ?? opts.careful.now) < DAY;
  const gone = wait ? [] : plan.gone;
  for (let i = 0; i < gone.length; i += 200) {
    const { error } = await db.from("library_files").delete().in("id", gone.slice(i, i + 200));
    if (error) throw error;
  }
  return {
    name: listing.name, found: listing.files.length, added: plan.added, removed: gone.length, kept: plan.gone.length - gone.length, unsure: plan.unsure,
    complete: listing.complete, copies: plan.copies, others: listing.others ?? [], rest: listing.rest ?? [],
  };
}
