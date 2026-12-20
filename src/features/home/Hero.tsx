import { ButtonLink } from "@/components/ui/button";
import { Container } from "@/components/ui/misc";
import type { PublicStats } from "@/lib/public-data";
import { PaperSpecimen } from "./PaperSpecimen";

function Arrow() {
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
      <path d="M3 8h9.5M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function Hero({ stats }: { stats: PublicStats | null }) {
  const cells = [
    { value: stats?.syllabuses ? String(stats.syllabuses) : "63", label: "Syllabuses" },
    { value: stats?.boards ? String(stats.boards) : "2", label: "Exam boards" },
    {
      value: stats && stats.questions > 0 ? stats.questions.toLocaleString("en-US") : "Soon",
      label: "Questions ready",
    },
    { value: "2021–25", label: "Past-paper years" },
  ];
  return (
    <section className="border-b border-line">
      <Container className="grid items-center gap-14 pb-16 pt-14 sm:pt-20 lg:grid-cols-[1.15fr_1fr] lg:gap-16 lg:pb-24">
        <div>
          <p className="eyebrow">Cambridge · Pearson Edexcel · IGCSE, O Level, A Level</p>
          <h1 className="mt-6 text-[44px] leading-[1.02] tracking-[-0.022em] sm:text-[58px] lg:text-[66px]">
            Exam papers, built from the <em className="font-serif italic text-accent">real</em> thing.
          </h1>
          <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-ink-2">
            Choose a syllabus, the topics and the total marks. PapaWiz puts together a print-ready paper from
            genuine past-paper questions, numbered and marked, in under a minute. Free, with no daily limits.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <ButtonLink href="/generate" size="lg">
              Build a paper
              <Arrow />
            </ButtonLink>
            <ButtonLink href="/#subjects" variant="secondary" size="lg">
              Browse subjects
            </ButtonLink>
          </div>
          <p className="mt-6 font-mono text-[11.5px] text-muted">
            Free account <span className="px-1.5 text-line-strong">/</span> No daily limits{" "}
            <span className="px-1.5 text-line-strong">/</span> A4 PDF
          </p>
        </div>
        <PaperSpecimen />
      </Container>
      <Container>
        <dl className="grid grid-cols-2 gap-px border-t border-line bg-line md:grid-cols-4">
          {cells.map((c) => (
            <div key={c.label} className="bg-paper px-5 py-6">
              <dt className="eyebrow">{c.label}</dt>
              <dd className="tabular mt-2 font-serif text-[30px] leading-none tracking-[-0.01em]">{c.value}</dd>
            </div>
          ))}
        </dl>
      </Container>
    </section>
  );
}
