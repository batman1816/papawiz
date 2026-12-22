import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { findSyllabus } from "@/features/generator/data";
import { Head } from "@/features/generator/Head";
import { groupPapers, openPaperHref, type PaperRow } from "@/features/generator/open-paper";
import { requireUser } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Past papers" };

const wrap = "mx-auto w-full max-w-6xl px-4 pb-24 md:px-6";
const card = "block h-full rounded-2xl border border-white/10 bg-[#0d0d0d] p-4 transition-colors hover:border-c1 focus-visible:border-c1";
const plural = (n: number, w: string) => `${n.toLocaleString("en-IN")} ${w}${n === 1 ? "" : "s"}`;

/** Every past paper in the bank by board, subject and year. Opening one puts its questions in the builder. */
export default async function PastPapersPage({ searchParams }: { searchParams: SearchParams }) {
  const syllabusId = first((await searchParams).syllabus);
  await requireUser(syllabusId ? `/past-papers?${new URLSearchParams({ syllabus: syllabusId })}` : "/past-papers");
  const catalog = await getCatalog();
  const pick = findSyllabus(catalog, syllabusId);

  if (pick) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("marking_papers", { p_version: pick.syllabus.version_id });
    const rows = (data ?? []) as PaperRow[];
    const years = groupPapers(rows);
    return (
      <div className={wrap}>
        <Head
          label={`past papers · ${pick.qualification.name}`}
          color="var(--color-c1)"
          title={pick.syllabus.subject.name}
          sticker="books"
          actions={<ButtonLink href="/past-papers" variant="secondary">← all subjects</ButtonLink>}
        >
          {pick.syllabus.code} · {plural(rows.length, "paper")}. press one to open it with its questions ticked, then print it or swap things around.
        </Head>
        {error ? (
          <p role="alert" className="rounded-2xl border border-c3/40 bg-c3/10 px-4 py-3 text-sm text-white">couldn&apos;t load the papers. refresh in a moment.</p>
        ) : rows.length === 0 ? (
          <p role="status" className="rounded-2xl bg-white/[0.04] px-4 py-6 text-center text-sm text-white/65">no papers here yet. they show up as soon as their questions are checked.</p>
        ) : (
          <>
            {years.length > 1 ? (
              <nav aria-label="Years" className="mb-8 flex flex-wrap gap-2">
                {years.map((y) => (
                  <a key={y.year} href={`#y${y.year}`} className="rounded-full border border-white/15 px-4 py-2.5 text-sm font-semibold hover:bg-white/10">{y.year}</a>
                ))}
              </nav>
            ) : null}
            <div className="space-y-12">
              {years.map((y) => (
                <section key={y.year} id={`y${y.year}`} aria-labelledby={`t${y.year}`} className="scroll-mt-24">
                  <h2 id={`t${y.year}`} className="mega text-[clamp(2.2rem,6vw,3.5rem)] text-white">{y.year}</h2>
                  {y.sessions.map((s) => (
                    <div key={s.series} className="mt-5">
                      <h3 className="label text-c1">{s.series.toLowerCase()}</h3>
                      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {s.papers.map((p) => (
                          <li key={p.id}>
                            <Link prefetch={false} href={openPaperHref(pick.syllabus.id, { year: p.year, series: p.series, paper: p.paper_number, variant: p.variant })} className={card}>
                              <span className="block font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">
                                {/^\d+$/.test(p.paper_number ?? "") ? `paper ${p.paper_number}` : (p.paper_number ?? "paper").toUpperCase()}
                                {p.variant ? <span className="text-white/45"> v{p.variant}</span> : null}
                              </span>
                              <span className="mt-1 block text-sm text-white/60">{plural(p.questions, "question")} · {plural(p.marks, "mark")}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
              ))}
            </div>
            <p className="mt-10 max-w-2xl text-sm text-white/50">
              a paper can have fewer marks here than the original: questions still being checked are left out. papawiz is independent and not endorsed by any exam board.
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={wrap}>
      <Head label="past papers" color="var(--color-c1)" title="past papers" sticker="books">
        real papers by subject and year. pick a subject.
      </Head>
      <div className="space-y-12">
        {catalog.map((b) =>
          b.qualifications.map((q) => {
            const live = q.syllabuses.filter((s) => s.questions > 0);
            if (live.length === 0) return null;
            return (
              <section key={q.id} aria-labelledby={`q${q.id}`}>
                <p className="label text-c1">{b.short_name ?? b.name}</p>
                <h2 id={`q${q.id}`} className="mt-1 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">{q.name}</h2>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {live.map((s) => (
                    <li key={s.id}>
                      <Link prefetch={false} href={`/past-papers?syllabus=${s.id}`} className={card}>
                        <span className="block font-display text-xl font-extrabold lowercase leading-tight tracking-[-0.03em]">{s.subject.name}</span>
                        <span className="mt-1 block text-sm text-white/60">{s.code} · {plural(s.questions, "question")}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          }),
        )}
      </div>
    </div>
  );
}
