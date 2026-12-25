import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { Head } from "@/features/generator/Head";
import { getPastPapers, getSubjects } from "@/features/library/data";
import { mergeYears, shortLevel } from "@/features/library/merge";
import { PaperBrowser } from "@/features/library/PaperBrowser";
import { first, type SearchParams } from "@/lib/search-params";

type Props = { params: Promise<{ code: string }>; searchParams: SearchParams };

const find = cache(async (code: string) => {
  const subjects = await getSubjects();
  return { failed: subjects === null, subject: subjects?.find((s) => s.code.toLowerCase() === decodeURIComponent(code).toLowerCase()) ?? null };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { subject: s } = await find((await params).code);
  if (!s) return { title: "Past papers" };
  return {
    title: `${s.subject} ${s.code} past papers`,
    description: `${s.qual} ${s.subject} (${s.code}) past papers${s.years ? ` from ${s.years}` : ""}. Practise any paper online or print it with its mark scheme, free.`,
    alternates: { canonical: `/past-papers/${s.code}` },
  };
}

/** One subject: choose a year, then a paper. */
export default async function SubjectPapersPage({ params, searchParams }: Props) {
  const [{ code }, sp] = await Promise.all([params, searchParams]);
  const { subject, failed } = await find(code);
  if (!subject && !failed) notFound();
  const data = subject ? await getPastPapers(subject.id) : null;
  const years = data ? mergeYears(data.papers, data.files) : [];
  const wanted = Number(first(sp.year));

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 md:px-6">
      <Head
        label={<Link href="/past-papers" className="inline-flex min-h-10 items-center hover:underline">← all subjects</Link>}
        color="var(--color-c1)"
        title={subject?.subject ?? "past papers"}
        small
        actions={subject && subject.papers > 0 ? <ButtonLink href={`/generate?syllabus=${subject.id}`} variant="secondary">make my own paper from these questions</ButtonLink> : null}
      >
        {subject ? `${shortLevel(subject.qual)} · ${subject.code}` : null}
      </Head>
      {!subject || !data ? (
        <Notice tone="danger" role="alert">we couldn&apos;t load these papers just now. refresh in a minute.</Notice>
      ) : (
        <PaperBrowser code={subject.code} syllabusId={subject.id} years={years} initialYear={years.some((y) => y.year === wanted) ? wanted : (years[0]?.year ?? 0)} />
      )}
      <p className="mt-10 max-w-2xl text-sm text-white/55">
        some papers have fewer marks here than the original, because questions still being checked are left out. papawiz is independent and not endorsed by any exam board.
      </p>
    </div>
  );
}
