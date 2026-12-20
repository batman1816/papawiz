import Link from "next/link";
import type { CatalogBoard } from "@/lib/public-data";

const QUAL_ORDER = ["o-level", "igcse", "as-a-level", "international-gcse", "international-a-level"];
const QUAL_LABEL: Record<string, string> = {
  "o-level": "o level",
  igcse: "igcse",
  "as-a-level": "as & a level",
  "international-gcse": "international gcse",
  "international-a-level": "international a level",
};
const QUAL_COLOR: Record<string, string> = {
  "o-level": "var(--color-c1)",
  igcse: "var(--color-c2)",
  "as-a-level": "var(--color-c4)",
  "international-gcse": "var(--color-c5)",
  "international-a-level": "var(--color-c6)",
};

/** Every syllabus we hold, as chips that jump straight into the paper builder. */
export function SubjectGrid({ catalog }: { catalog: CatalogBoard[] }) {
  const quals = catalog
    .filter((b) => !/\(sample\)/i.test(b.name))
    .flatMap((b) => b.qualifications.map((q) => ({ ...q, board: b.short_name ?? b.name })))
    .sort((a, b) => QUAL_ORDER.indexOf(a.slug) - QUAL_ORDER.indexOf(b.slug));
  if (quals.length === 0) return null;
  return (
    <section id="subjects" className="relative scroll-mt-24 px-4 pb-32 md:px-6 md:pb-44">
      <div className="mx-auto max-w-6xl">
        <p className="label text-white/50">pick yours · tap to start building</p>
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {quals.map((q) => (
            <div key={q.id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 md:p-7">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="font-display text-[28px] font-extrabold lowercase leading-none tracking-[-0.05em]">
                  <span style={{ color: QUAL_COLOR[q.slug] ?? "#fff" }}>{QUAL_LABEL[q.slug] ?? q.name}</span>
                </h3>
                <span className="label text-white/40">{q.board}</span>
              </div>
              <ul className="mt-5 flex flex-wrap gap-2">
                {q.syllabuses.map((s) => (
                  <li key={s.id}>
                    <Link
                      href={`/generate?syllabus=${s.id}`}
                      className="group flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.03] py-1.5 pl-3.5 pr-2 text-[14px] text-white/85 transition-colors hover:border-white/40 hover:bg-white/[0.07] hover:text-white"
                    >
                      {s.title.toLowerCase()}
                      <span className="rounded-full bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] text-white/55 group-hover:text-white">
                        {s.code}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
