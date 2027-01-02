// Looks at the shared Google Drive folders and brings the past papers list up to date. pg_cron calls it every 10 minutes.
// It takes no input and leaves a folder alone until its next check is due, so calling it early does nothing.
// The service key is provided by Supabase and never leaves here.
// drive.ts, parse-name.ts and sync.ts are copies of src/features/library/*: deploy all four files together.
import { createClient } from "npm:@supabase/supabase-js@2";
import { DriveError, type Pending } from "./drive.ts";
import { syncFolder } from "./sync.ts";

type Folder = { id: string; drive_id: string; last_found: number };
type Status = {
  name: string; found: number; unsure: string[]; unsure_count: number; complete: boolean; suspect_since: number | null; problem: string | null;
  copies?: number; others?: string[]; others_count?: number;
  /** A folder too big for one check: what the next one goes on with. */
  rest?: Pending[];
};

// Each check reads every sub-folder's page at Google, so big folders are read less often. A little under 10, 30 and 60 minutes.
// One that wasn't finished goes on at the next check.
const waitMinutes = (files: number, rest: number) => (rest ? 8 : files > 1500 ? 58 : files > 300 ? 28 : 8);

// the database hands keys back in its own order
const text = (s: Record<string, Status>) => JSON.stringify(Object.keys(s).sort().map((k) => [k, Object.entries(s[k]).sort(([a], [b]) => (a < b ? -1 : 1))]));

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const [folders, syllabuses, setting] = await Promise.all([
    db.from("library_folders").select("id, drive_id, last_found").order("last_synced_at", { nullsFirst: true }),
    db.from("syllabuses").select("id, code"),
    db.from("app_settings").select("value").eq("key", "library.sync").maybeSingle(),
  ]);
  if (folders.error || syllabuses.error || setting.error || !syllabuses.data.length) return Response.json({ ok: false }, { status: 500 });

  const codes = new Map(syllabuses.data.map((s) => [s.code as string, s.id as string]));
  const old = (setting.data?.value ?? {}) as Record<string, Status>;
  const status: Record<string, Status> = {};
  const started = Date.now();
  let checked = 0, added = 0, removed = 0;

  for (const f of folders.data as Folder[]) {
    const was = old[f.drive_id];
    if (was) status[f.drive_id] = was;
    if (Date.now() - started > 60_000) continue; // the rest comes first next time
    const now = Date.now();
    const due = new Date(now - waitMinutes(f.last_found, was?.rest?.length ?? 0) * 60_000).toISOString();
    const claim = await db.from("library_folders").update({ last_synced_at: new Date(now).toISOString() }).eq("id", f.id).or(`last_synced_at.is.null,last_synced_at.lt.${due}`).select("id");
    if (claim.error || !claim.data.length) continue;
    checked++;
    try {
      const from = was?.rest ?? [];
      // Supabase stops us after 150 seconds, and what was read still has to be saved
      const skip = (folders.data as Folder[]).filter((x) => x.id !== f.id).map((x) => x.drive_id); // they have their own turn
      const r = await syncFolder(db, f, codes, { from, skip, budgetMs: Math.min(70_000, 105_000 - (now - started)), careful: { suspectSince: was?.suspect_since ?? null, now } });
      const before = from.length && was ? was : null; // the first part of this look
      const unsure = [...(before?.unsure ?? []), ...r.unsure], others = [...(before?.others ?? []), ...r.others], found = (before?.found ?? 0) + r.found;
      added += r.added;
      removed += r.removed;
      await db.from("library_folders").update({ name: r.name.slice(0, 300), ...(r.kept ? {} : { last_found: r.complete ? found : Math.max(found, f.last_found) }) }).eq("id", f.id);
      status[f.drive_id] = {
        name: r.name, found, unsure: unsure.slice(0, 50), unsure_count: (before?.unsure_count ?? 0) + r.unsure.length, complete: r.complete,
        copies: (before?.copies ?? 0) + r.copies, others: others.slice(0, 50), others_count: (before?.others_count ?? 0) + r.others.length, rest: r.rest,
        suspect_since: r.kept ? (was?.suspect_since ?? now) : null, problem: null,
      };
    } catch (e) {
      const problem = e instanceof DriveError ? e.message : "couldn't save the papers.";
      status[f.drive_id] = { ...(was ?? { name: "", found: 0, unsure: [], unsure_count: 0, complete: false, suspect_since: null }), problem };
    }
  }

  // written only when something changed, so quiet checks leave nothing behind
  if (text(status) !== text(old)) {
    await db.from("app_settings").upsert({ key: "library.sync", value: status, is_public: false }, { onConflict: "key" });
  }
  return Response.json({ ok: true, checked, added, removed });
});
