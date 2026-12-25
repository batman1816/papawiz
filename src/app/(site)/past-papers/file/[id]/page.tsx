import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { getSubjects } from "@/features/library/data";
import { driveDownload, drivePreview, driveView } from "@/features/library/drive";
import { paperName, sessionName } from "@/features/library/merge";
import { KIND_LABEL, type FileKind } from "@/features/library/parse-name";
import { cn } from "@/lib/cn";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Past paper", robots: { index: false } };

type FileRow = {
  id: string; provider: "gdrive" | "supabase"; drive_id: string | null; storage_path: string | null; file_name: string; kind: FileKind;
  syllabus_id: string | null; year: number | null; series: string | null; paper_number: string | null; variant: string | null;
};

/** One original PDF, shown inside the site. The database only answers for files students may see. */
export default async function PaperFilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data, error }, subjects] = await Promise.all([supabase.rpc("library_file", { p_id: id }), getSubjects()]);
  if (!error && !data) notFound();
  const f = data as FileRow | null;
  const subject = subjects?.find((s) => s.id === f?.syllabus_id);

  let view: string | null = null;
  let open: string | null = null;
  let download: string | null = null;
  if (f?.provider === "gdrive" && f.drive_id) {
    view = drivePreview(f.drive_id);
    open = driveView(f.drive_id);
    download = driveDownload(f.drive_id);
  } else if (f?.storage_path) {
    const store = supabase.storage.from("past-papers");
    const [a, b] = await Promise.all([store.createSignedUrl(f.storage_path, 3600), store.createSignedUrl(f.storage_path, 3600, { download: f.file_name })]);
    view = open = a.data?.signedUrl ?? null;
    download = b.data?.signedUrl ?? null;
  }
  const back = subject ? `/past-papers/${subject.code}${f?.year ? `?year=${f.year}` : ""}` : "/past-papers";
  const title = f ? [subject?.subject, f.paper_number ? paperName(subject?.code ?? "", f.paper_number, f.variant) : null].filter(Boolean).join(" · ") || f.file_name : "past paper";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-6 md:px-6">
      <Link href={back} className="inline-flex min-h-11 items-center text-sm font-semibold text-c1 hover:underline">← back to papers</Link>
      <div className="mt-1 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em] md:text-4xl">{title}</h1>
          {f ? <p className="mt-1 text-white/65">{KIND_LABEL[f.kind]}{f.year && f.series ? ` · ${sessionName(f.series)} ${f.year}` : ""}</p> : null}
        </div>
        {open && download ? (
          <div className="flex flex-wrap gap-2">
            <a href={download} className={buttonClass("primary")}>download PDF</a>
            <a href={open} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>open full screen</a>
          </div>
        ) : null}
      </div>
      {view ? (
        <iframe src={view} title={`${title}, ${f ? KIND_LABEL[f.kind] : ""}`} className={cn("mt-5 h-[78dvh] w-full rounded-2xl border border-white/10 bg-white", f?.provider === "supabase" && "hidden md:block")} allow="fullscreen" />
      ) : null}
      {/* Phones can't show a plain PDF inside a page (Drive brings its own viewer, so those are fine). */}
      {view && f?.provider === "supabase" ? <p className="mt-6 rounded-2xl bg-white/[0.04] px-5 py-6 text-center text-white/70 md:hidden">press &ldquo;open full screen&rdquo; to read it on your phone.</p> : null}
      {view ? null : (
        <Notice tone="danger" role="alert" className="mt-6">this PDF couldn&apos;t be opened just now. try again in a minute.</Notice>
      )}
    </div>
  );
}
