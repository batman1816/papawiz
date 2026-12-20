import Link from "next/link";
import { Container, SectionLabel } from "@/components/ui/misc";
import type { CatalogBoard } from "@/lib/public-data";

const QUAL_ORDER = ["igcse", "o-level", "as-a-level", "international-gcse", "international-a-level"];

export function SubjectIndex({ catalog }: { catalog: CatalogBoard[] }) {
  const boards = catalog.filter((b) => !/\(sample\)/i.test(b.name));
  return (
    <section id="subjects" className="scroll-mt-8 border-t border-line bg-white py-20 sm:py-28">
      <Container>
        <div data-reveal className="grid gap-6 lg:grid-cols-[1fr_1.2fr] lg:items-end">
          <div>
            <SectionLabel index="02">Subjects</SectionLabel>
            <h2 className="mt-5 text-[34px] leading-[1.1] sm:text-[42px]">The syllabuses students in Bangladesh sit.</h2>
          </div>
          <p className="max-w-xl text-[15px] leading-relaxed text-muted lg:justify-self-end">
            The Cambridge and Pearson Edexcel subjects most taken in Bangladesh, with question papers from 2021 to
            2025. Choose one to start building.
          </p>
        </div>

        {boards.length === 0 ? (
          <p className="mt-14 text-sm text-muted">The subject list is loading. Please refresh in a moment.</p>
        ) : (
          <div className="mt-16 space-y-16">
            {boards.map((board) => (
              <div key={board.id} data-reveal>
                <div className="flex items-baseline justify-between gap-4 border-b border-ink pb-3">
                  <h3 className="text-[26px]">{board.name}</h3>
                  <span className="eyebrow">
                    {board.qualifications.reduce((n, q) => n + q.syllabuses.length, 0)} syllabuses
                  </span>
                </div>
                <div className="mt-8 grid gap-x-14 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
                  {[...board.qualifications]
                    .sort((a, b) => QUAL_ORDER.indexOf(a.slug) - QUAL_ORDER.indexOf(b.slug))
                    .map((q) => (
                      <div key={q.id}>
                        <p className="eyebrow text-ink">{q.name}</p>
                        <ul className="mt-3">
                          {q.syllabuses.map((s) => (
                            <li key={s.id}>
                              <Link
                                href={`/generate?syllabus=${s.id}`}
                                className="group flex items-baseline gap-2 py-[7px] text-[14.5px]"
                              >
                                <span className="text-ink-2 transition-colors group-hover:text-accent">{s.title}</span>
                                <span className="leader" aria-hidden="true" />
                                <span className="font-mono text-[12.5px] text-muted group-hover:text-accent">{s.code}</span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Container>
    </section>
  );
}
