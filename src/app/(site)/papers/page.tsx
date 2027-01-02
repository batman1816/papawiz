import { DownloadLink } from "@/components/ui/download-link";
import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Head } from "@/features/generator/Head";
import { formatDate } from "@/features/papers/format";
import { PaperListActions } from "@/features/papers/PaperListActions";

export const metadata: Metadata = { title: "My papers" };

type Row = {
  id: string;
  title: string;
  total_marks: number;
  target_marks: number | null;
  duration_minutes: number | null;
  created_at: string;
  syllabus_versions: { syllabuses: { code: string; title: string } | null } | null;
  generated_paper_items: Array<{ count: number }>;
};

export default async function PapersPage() {
  const user = await requireUser("/papers");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("generated_papers")
    .select("id, title, total_marks, target_marks, duration_minutes, created_at, syllabus_versions(syllabuses(code, title)), generated_paper_items(count)")
    .eq("user_id", user.id) // only my own, even if the account is staff
    .order("created_at", { ascending: false })
    .limit(100);
  const papers = (data ?? []) as unknown as Row[];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 md:px-6">
      <Head tight small label="my papers" color="var(--color-c1)" title="your stash" sticker="memo" actions={papers.length > 0 ? <ButtonLink href="/generate" size="lg">make a paper <span aria-hidden="true">✨</span></ButtonLink> : null}>
        every paper you&apos;ve made, newest first. open one to change it, or grab the PDF.
      </Head>
      {error ? (
        <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
          couldn&apos;t load your papers. refresh in a moment.
        </p>
      ) : papers.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/20 px-6 py-16 text-center">
          <p className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">your stash is empty</p>
          <p className="mx-auto mt-2 max-w-md text-white/60">pick a subject, press make my paper, and it lands here by itself. free, no cap.</p>
          <div className="mt-6 flex justify-center">
            <ButtonLink href="/generate" size="lg">make a paper <span aria-hidden="true">✨</span></ButtonLink>
          </div>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3">
          {papers.map((p) => {
            const syl = p.syllabus_versions?.syllabuses;
            const count = p.generated_paper_items[0]?.count ?? 0;
            return (
              <li key={p.id} className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <p className="label text-white/45">
                    {syl ? `${syl.code} ${syl.title.toLowerCase()}` : "paper"} · {formatDate(p.created_at)}
                  </p>
                  <Link href={`/papers/${p.id}`} className="mt-1 block truncate font-display text-2xl font-extrabold lowercase tracking-[-0.04em] hover:text-[var(--color-c6)]">
                    {p.title}
                  </Link>
                  <p className="mt-1 text-sm text-white/60">
                    <span className="font-semibold text-white">{p.total_marks}</span>
                    {p.target_marks ? `/${p.target_marks}` : ""} marks · {count} {count === 1 ? "question" : "questions"}
                    {p.duration_minutes ? ` · ${p.duration_minutes} min` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ButtonLink href={`/papers/${p.id}`} variant="white" aria-label={`open ${p.title}`}>open</ButtonLink>
                  <DownloadLink href={`/papers/${p.id}/pdf?copy=student&download=1`} className={buttonClass("secondary")} aria-label={`download ${p.title} as a PDF`}>download</DownloadLink>
                  <PaperListActions id={p.id} title={p.title} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
