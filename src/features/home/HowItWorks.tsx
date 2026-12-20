import { Container, SectionLabel } from "@/components/ui/misc";

const steps = [
  {
    n: "01",
    title: "Pick the syllabus",
    text: "Cambridge IGCSE, O Level and AS & A Level, or Pearson Edexcel International GCSE and International A Level.",
  },
  {
    n: "02",
    title: "Set the paper",
    text: "Choose topics, total marks, time and the mix of easy, medium and hard questions. Keep the questions you like and reshuffle the rest.",
  },
  {
    n: "03",
    title: "Print it",
    text: "Download a clean A4 PDF with numbered questions, marks and answer space, and a teacher copy listing where every question came from.",
  },
];

export function HowItWorks() {
  return (
    <section className="py-20 sm:py-28">
      <Container>
        <div data-reveal className="max-w-2xl">
          <SectionLabel index="01">How it works</SectionLabel>
          <h2 className="mt-5 text-[34px] leading-[1.1] sm:text-[42px]">From syllabus to printed paper in three steps.</h2>
        </div>
        <ol className="mt-14 grid gap-10 md:grid-cols-3 md:gap-0">
          {steps.map((s, i) => (
            <li
              key={s.n}
              data-reveal
              className={`border-t border-ink pt-6 md:pr-8 ${i > 0 ? "md:pl-8" : ""} ${i > 0 ? "md:border-l md:border-l-line" : ""}`}
            >
              <span className="font-serif text-[44px] leading-none text-accent">{s.n}</span>
              <h3 className="mt-5 text-[22px]">{s.title}</h3>
              <p className="mt-3 text-[15px] leading-relaxed text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
