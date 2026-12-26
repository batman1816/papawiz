import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Notice } from "@/components/ui/misc";
import { Head } from "@/features/generator/Head";
import { getPaperFiles, getSubjects } from "@/features/library/data";
import { mergeYears, shortLevel } from "@/features/library/merge";
import { PaperBrowser } from "@/features/library/PaperBrowser";
import { getUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ code: string }>; searchParams: SearchParams };

const find = cache(async (code: string) => {
  const subjects = await getSubjects();
  return { failed: subjects === null, subject: subjects?.find((s) => s.code.toLowerCase() === decodeURIComponent(code).toLowerCase()) ?? null };
});

/** The papers this student ticked and saved. Not worth an error page: without them the list still works. */
async function getMarks(syllabusId: string): Promise<{ done: string[]; bookmarked: string[] }> {
  const none = { done: [], bookmarked: [] };
  if (!(await getUser())) return none;
  const { data } = await (await createClient()).rpc("my_papers", { p_syllabus: syllabusId });
  return data ?? none;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { subject: s } = await find((await params).code);
  if (!s) return { title: "Past papers" };
  return {
    title: `${s.subject} ${s.code} past papers`,
    description: `${s.qual} ${s.subject} (${s.code}) past papers and mark schemes by year. Open or download the original PDFs, free.`,
    alternates: { canonical: `/past-papers/${s.code}` },
  };
}

/** One subject: choose a year, then a paper. */
export default async function SubjectPapersPage({ params, searchParams }: Props) {
  const [{ code }, sp] = await Promise.all([params, searchParams]);
  const { subject, failed } = await find(code);
  if (!subject && !failed) notFound();
  const [files, marks] = subject ? await Promise.all([getPaperFiles(subject.id), getMarks(subject.id)]) : [null, null];
  const years = mergeYears(files ?? []);
  const wanted = Number(first(sp.year));

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 md:px-6">
      <Head
        label={<Link href="/past-papers" className="inline-flex min-h-10 items-center hover:underline">← all subjects</Link>}
        color="var(--color-c1)"
        title={subject?.subject ?? "past papers"}
        small
      >
        {subject ? `${shortLevel(subject.qual)} · ${subject.code}` : null}
      </Head>
      {!subject || !files ? (
        <Notice tone="danger" role="alert">we couldn&apos;t load these papers just now. refresh in a minute.</Notice>
      ) : (
        <PaperBrowser code={subject.code} years={years} initialYear={years.some((y) => y.year === wanted) ? wanted : (years[0]?.year ?? 0)} done={marks?.done ?? []} saved={marks?.bookmarked ?? []} />
      )}
      <p className="mt-10 max-w-2xl text-sm text-white/55">
        papawiz is independent and not endorsed by any exam board.
      </p>
    </div>
  );
}
