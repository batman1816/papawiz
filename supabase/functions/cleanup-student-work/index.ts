// Deletes photos of solved papers: everything past 7 days, already marked, or abandoned for a day.
// Runs every hour from pg_cron. It takes no input and only ever deletes what student_work_to_delete()
// lists, so calling it early is harmless. The service key is provided by Supabase and never leaves here.
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "student-work";

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: due, error } = await db.rpc("student_work_to_delete");
  if (error) return Response.json({ ok: false }, { status: 500 });

  let cleaned = 0;
  let failed = 0;
  for (const s of (due ?? []) as { id: string; user_id: string }[]) {
    const dir = `${s.user_id}/${s.id}`;
    const list = await db.storage.from(BUCKET).list(dir, { limit: 100 });
    if (list.error) { failed++; continue; }
    if (list.data.length > 0) {
      const gone = await db.storage.from(BUCKET).remove(list.data.map((f) => `${dir}/${f.name}`));
      if (gone.error) { failed++; continue; }
    }
    const { data: row } = await db.from("marking_submissions").select("status").eq("id", s.id).maybeSingle();
    const upd = await db.from("marking_submissions")
      .update({ photos_deleted_at: new Date().toISOString(), ...(row && row.status !== "done" ? { status: "expired" } : {}) })
      .eq("id", s.id);
    if (upd.error) failed++; else cleaned++;
  }
  return Response.json({ ok: failed === 0, cleaned, failed });
});
