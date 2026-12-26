import { ButtonLink } from "@/components/ui/button";
import { Badge, Card, Notice } from "@/components/ui/misc";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { AdminHeader } from "@/features/admin/AdminHeader";
import { addDriveAction, removeFileAction, removeFolderAction, saveFileAction, setLibraryOpenAction, syncFolderAction } from "@/features/library/actions";
import { allSyllabuses } from "@/features/library/data";
import { FactsEditor, GradesEditor, type PaperFacts, type SavedBoundary } from "@/features/library/GradesEditor";
import { paperKey, paperName, sessionKey, sessionName, shortLevel } from "@/features/library/merge";
import { KIND_LABEL, missingDetails, SERIES, type FileKind } from "@/features/library/parse-name";
import { UploadPdfs } from "@/features/library/UploadPdfs";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDate } from "@/lib/format-date";
import { getCatalog } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Past papers" };
export const maxDuration = 60;

const PAGE = 40;
const LIMIT_MB = 120;
type Row = {
  id: string; provider: string; file_name: string; kind: FileKind; syllabus_id: string | null; year: number | null; series: string | null;
  paper_number: string | null; variant: string | null; hidden: boolean;
};
const TABS = [["todo", "needs details"], ["all", "all papers"], ["hidden", "hidden"]] as const;

export default async function AdminPapersPage({ searchParams }: { searchParams: SearchParams }) {
  const account = await requireStaff("/admin/papers");
  const canEdit = isStaff(account, ["admin", "content_editor"]);
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().slice(0, 80);
  const page = Math.max(1, Math.min(500, Number(first(sp.page)) || 1));
  const supabase = await createClient();

  const files = () => supabase.from("library_files").select("*", { count: "exact", head: true });
  const [folders, total, todo, open, bytes, catalog] = await Promise.all([
    supabase.from("library_folders").select("id, drive_id, name, last_synced_at, last_found").order("created_at"),
    files(),
    files().or("syllabus_id.is.null,year.is.null,series.is.null"),
    supabase.from("app_settings").select("value").eq("key", "library.show_originals").maybeSingle(),
    supabase.rpc("library_bytes"),
    getCatalog(),
  ]);
  const isOpen = (open.data?.value as { on?: boolean } | undefined)?.on === true;
  const wanted = first(sp.show);
  const show = TABS.some(([k]) => k === wanted) ? wanted! : (todo.count ?? 0) > 0 ? "todo" : "all";

  let list = supabase.from("library_files").select("id, provider, file_name, kind, syllabus_id, year, series, paper_number, variant, hidden", { count: "exact" });
  if (show === "todo") list = list.or("syllabus_id.is.null,year.is.null,series.is.null");
  if (show === "hidden") list = list.eq("hidden", true);
  if (q) list = list.ilike("file_name", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  const rows = await list.order("file_name").order("id").range((page - 1) * PAGE, page * PAGE - 1);

  const syllabuses = allSyllabuses(catalog);
  const byId = new Map(syllabuses.map((s) => [s.id, s]));
  const keysOf = (r: Row): string[] => {
    const code = r.syllabus_id ? byId.get(r.syllabus_id)?.code : undefined;
    if (r.kind !== "question_paper" || !code || !r.year || !r.series || !r.paper_number) return [];
    return [paperKey(code, r.year, r.series, r.paper_number, r.variant), sessionKey(code, r.year, r.series)];
  };
  const keys = [...new Set(((rows.data ?? []) as Row[]).flatMap(keysOf))];
  const boundaries = keys.length
    ? (((await supabase.from("grade_boundaries").select("id, applies_to, scope, option:option_code, papers, max_mark, grades").in("applies_to", keys).order("scope", { ascending: false }).order("option_code")).data ?? []) as SavedBoundary[])
    : [];
  const facts = keys.length ? (((await supabase.from("paper_facts").select("paper_key, duration_minutes, total_marks").in("paper_key", keys)).data ?? []) as PaperFacts[]) : [];
  const failed = Boolean(folders.error || total.error || todo.error || rows.error);
  const pages = Math.ceil((rows.count ?? 0) / PAGE);
  const href = (over: Record<string, string>) => `/admin/papers?${new URLSearchParams({ show, ...(q ? { q } : {}), ...over })}#list`;

  return (
    <>
      <AdminHeader section="past papers" title="past papers" actions={<ButtonLink href="/past-papers" variant="secondary" size="sm">see what students see</ButtonLink>}>
        add original PDFs here. students find them on the past papers page.
      </AdminHeader>
      <div className="mt-8 space-y-5">
        {!canEdit ? <Notice tone="warn">you can look here, but only editors and admins can change papers.</Notice> : null}
        {failed ? <Notice tone="danger" role="alert">couldn&apos;t load everything just now. refresh before changing anything.</Notice> : null}

        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="p-5 sm:p-6">
            <h2 className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">from Google Drive</h2>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-white/70">
              <li>put your PDFs in a Drive folder. folders inside it are fine.</li>
              <li>press share, then choose &ldquo;anyone with the link&rdquo; and &ldquo;viewer&rdquo;.</li>
              <li>paste the link here.</li>
            </ol>
            <ActionForm action={addDriveAction} className="mt-4">
              <Field label="folder or file link" htmlFor="links" hint="more than one? put each on its own line.">
                <Textarea id="links" name="links" required rows={2} className="min-h-20" placeholder="https://drive.google.com/drive/folders/…" />
              </Field>
              <SubmitButton className="mt-3" pendingLabel="reading Drive…" disabled={!canEdit}>add from Drive</SubmitButton>
            </ActionForm>
          </Card>
          <div className="grid content-start gap-5">
            <Card className="p-5 sm:p-6">
              <h2 className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">from this computer</h2>
              <p className="mb-4 mt-2 text-sm text-white/70">name files like <code>0580_s23_qp_42.pdf</code> or <code>WBS11 January 2024.pdf</code> and we fill in the details.</p>
              {canEdit ? <UploadPdfs usedMb={Math.round(Number(bytes.data ?? 0) / 1048576)} limitMb={LIMIT_MB} /> : null}
            </Card>
            <Card className="p-5 sm:p-6">
              <h2 className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">show original PDFs: {isOpen ? "on" : "off"}</h2>
              <p className="mt-2 text-sm text-white/70">exam boards do not allow past papers on websites without permission. this switch hides every original PDF at once.</p>
              <ActionForm action={setLibraryOpenAction} className="mt-3">
                <input type="hidden" name="on" value={isOpen ? "false" : "true"} />
                <SubmitButton variant="secondary" disabled={!canEdit}>{isOpen ? "hide all original PDFs" : "show original PDFs"}</SubmitButton>
              </ActionForm>
            </Card>
          </div>
        </div>

        {(folders.data ?? []).length > 0 ? (
          <Card className="p-5 sm:p-6">
            <h2 className="font-display text-2xl font-extrabold lowercase tracking-[-0.03em]">your Drive folders</h2>
            <p className="mt-1 text-sm text-white/60">new PDFs in Drive show up on their own, usually within 15 minutes (up to about an hour for very big folders). can&apos;t wait? press refresh.</p>
            <ul className="mt-3 divide-y divide-white/10">
              {(folders.data ?? []).map((f) => (
                <li key={f.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <a href={`https://drive.google.com/drive/folders/${f.drive_id}`} target="_blank" rel="noreferrer" className="break-words font-semibold underline-offset-4 hover:underline">{f.name} ↗</a>
                    <p className="text-sm text-white/60">{f.last_found} PDFs{f.last_synced_at ? ` · read ${formatDate(f.last_synced_at)}` : ""}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ActionForm action={syncFolderAction}>
                      <input type="hidden" name="id" value={f.id} />
                      <SubmitButton size="sm" variant="white" pendingLabel="reading…" disabled={!canEdit}>refresh</SubmitButton>
                    </ActionForm>
                    <ActionForm action={removeFolderAction}>
                      <input type="hidden" name="id" value={f.id} />
                      <SubmitButton size="sm" variant="ghost" disabled={!canEdit}>remove from site</SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        <section id="list" aria-labelledby="list-title" className="scroll-mt-24 pt-4">
          <h2 id="list-title" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">papers you added</h2>
          {(total.count ?? 0) === 0 ? (
            <p className="mt-3 rounded-2xl bg-white/[0.04] px-5 py-8 text-center text-white/70">nothing yet. paste your Drive folder link above and they appear here.</p>
          ) : (
            <>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <nav aria-label="Filter" className="flex flex-wrap gap-2">
                  {TABS.map(([k, label]) => (
                    <ButtonLink key={k} href={`/admin/papers?show=${k}#list`} size="sm" variant={show === k ? "white" : "secondary"} aria-current={show === k ? "page" : undefined}>
                      {label}{k === "todo" ? ` (${todo.count ?? 0})` : k === "all" ? ` (${total.count ?? 0})` : ""}
                    </ButtonLink>
                  ))}
                </nav>
                <form action="/admin/papers#list" className="flex gap-2">
                  <input type="hidden" name="show" value={show} />
                  <Input name="q" type="search" defaultValue={q} aria-label="Search file names" placeholder="search file names" className="h-11" />
                  <SubmitButton variant="secondary">search</SubmitButton>
                </form>
              </div>
              {(rows.data ?? []).length === 0 ? (
                <p className="mt-4 rounded-2xl bg-white/[0.04] px-5 py-8 text-center text-white/70">{show === "todo" && !q ? "all sorted. every paper has its details." : "nothing matches."}</p>
              ) : (
                <ul className="mt-4 space-y-2">
                  {(rows.data as Row[]).map((r) => <FileItem key={r.id} r={r} canEdit={canEdit} syllabuses={syllabuses} subject={r.syllabus_id ? byId.get(r.syllabus_id) : undefined} boundaries={keysOf(r).length ? boundaries.filter((b) => keysOf(r).includes(b.applies_to)) : null} facts={facts.find((f) => keysOf(r).includes(f.paper_key))} />)}
                </ul>
              )}
              {pages > 1 ? (
                <nav aria-label="Pages" className="mt-5 flex items-center justify-center gap-3 text-sm">
                  {page > 1 ? <ButtonLink href={href({ page: String(page - 1) })} size="sm" variant="secondary">← earlier</ButtonLink> : null}
                  <span className="text-white/60">page {page} of {pages}</span>
                  {page < pages ? <ButtonLink href={href({ page: String(page + 1) })} size="sm" variant="secondary">next →</ButtonLink> : null}
                </nav>
              ) : null}
            </>
          )}
        </section>
      </div>
    </>
  );
}

type ItemProps = {
  r: Row;
  canEdit: boolean;
  syllabuses: ReturnType<typeof allSyllabuses>;
  subject?: { code: string; subject: string };
  /** Null: this file cannot have any. */
  boundaries: SavedBoundary[] | null;
  facts: PaperFacts | undefined;
};

function FileItem({ r, canEdit, syllabuses, subject, boundaries, facts }: ItemProps) {
  const missing = missingDetails(r);
  const id = (k: string) => `${k}-${r.id}`;
  return (
    <li className="rounded-2xl border border-white/10 bg-[#0d0d0d]">
      <details className="group">
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3.5">
          <span className="min-w-0 flex-1 basis-56">
            <span className="block break-words font-semibold">{subject ? `${subject.subject} ${subject.code}${r.paper_number ? ` · ${paperName(subject.code, r.paper_number, r.variant)}` : ""}` : r.file_name}</span>
            <span className="block break-words text-sm text-white/55">
              {KIND_LABEL[r.kind]}{r.year ? ` · ${r.series ? `${sessionName(r.series)} ` : ""}${r.year}` : ""}{subject ? ` · ${r.file_name}` : ""}
            </span>
          </span>
          {missing.length ? <Badge tone="warn">needs {missing.join(", ")}</Badge> : r.hidden ? <Badge>hidden</Badge> : <Badge tone="success">showing</Badge>}
          <span className="text-sm font-semibold text-c6 underline-offset-4 group-hover:underline">edit</span>
        </summary>
        <div className="border-t border-white/10 p-4">
          <ActionForm action={saveFileAction}>
            <input type="hidden" name="id" value={r.id} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="subject" htmlFor={id("s")} className="sm:col-span-2">
                <Select id={id("s")} name="syllabus_id" defaultValue={r.syllabus_id ?? ""}>
                  <option value="">choose a subject</option>
                  {[...new Set(syllabuses.map((s) => s.qual))].map((qual) => (
                    <optgroup key={qual} label={shortLevel(qual)}>
                      {syllabuses.filter((s) => s.qual === qual).map((s) => <option key={s.id} value={s.id}>{s.subject} ({s.code})</option>)}
                    </optgroup>
                  ))}
                </Select>
              </Field>
              <Field label="what is it" htmlFor={id("k")}>
                <Select id={id("k")} name="kind" defaultValue={r.kind}>
                  {Object.entries(KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </Select>
              </Field>
              <Field label="year" htmlFor={id("y")}><Input id={id("y")} name="year" inputMode="numeric" defaultValue={r.year ?? ""} placeholder="2023" /></Field>
              <Field label="session" htmlFor={id("e")}>
                <Select id={id("e")} name="series" defaultValue={r.series ?? ""}>
                  <option value="">choose a session</option>
                  {SERIES.map((s) => <option key={s} value={s}>{sessionName(s)}</option>)}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="paper" htmlFor={id("p")}><Input id={id("p")} name="paper_number" defaultValue={r.paper_number ?? ""} placeholder="4" /></Field>
                <Field label="variant" htmlFor={id("v")}><Input id={id("v")} name="variant" defaultValue={r.variant ?? ""} placeholder="2" /></Field>
              </div>
            </div>
            <label className="mt-4 flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-semibold">
              <input type="checkbox" name="hidden" defaultChecked={r.hidden} className="size-5 accent-[var(--color-c6)]" />
              hide from students
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <SubmitButton disabled={!canEdit}>save</SubmitButton>
              <ButtonLink href={`/past-papers/file/${r.id}`} prefetch={false} variant="secondary">open PDF</ButtonLink>
            </div>
          </ActionForm>
          {boundaries ? <GradesEditor fileId={r.id} saved={boundaries} canEdit={canEdit} /> : null}
          {boundaries ? <FactsEditor fileId={r.id} facts={facts} canEdit={canEdit} /> : null}
          <ActionForm action={removeFileAction} className="mt-3">
            <input type="hidden" name="id" value={r.id} />
            <SubmitButton variant="ghost" size="sm" disabled={!canEdit}>remove from site</SubmitButton>
          </ActionForm>
        </div>
      </details>
    </li>
  );
}
