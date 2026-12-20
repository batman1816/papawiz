import Link from "next/link";
import { Container, SectionLabel } from "@/components/ui/misc";

const faqs: { q: string; a: React.ReactNode }[] = [
  {
    q: "Are these real exam questions?",
    a: "Yes. Every question comes from a published Cambridge International or Pearson Edexcel question paper. The teacher copy of each paper lists the year, series and paper every question came from.",
  },
  {
    q: "Is it really free?",
    a: "Yes. A free account lets you build and download as many papers as you like. Free PDFs carry a small PapaWiz watermark; Premium removes it.",
  },
  {
    q: "Which subjects and years are covered?",
    a: (
      <>
        The Cambridge IGCSE, O Level and AS & A Level and Pearson Edexcel International GCSE and International A Level
        subjects most studied in Bangladesh, with papers from 2021 to 2025. See the{" "}
        <Link href="/#subjects" className="text-accent underline underline-offset-4">
          full list
        </Link>
        .
      </>
    ),
  },
  {
    q: "Can I choose topics and difficulty?",
    a: "Yes. Pick whole chapters or single topics, the total marks and time, the question types, and a mix of easy, medium and hard questions. If there aren't enough questions for what you asked, PapaWiz tells you instead of padding the paper.",
  },
  {
    q: "How do I pay for Premium?",
    a: "With bKash, Nagad or a bank transfer. Send the amount, enter the transaction ID on the upgrade page, and we switch Premium on, usually within a day.",
  },
  {
    q: "Who owns the questions?",
    a: (
      <>
        The exam boards do. PapaWiz is an independent tool for teaching and revision and is not affiliated with
        Cambridge or Pearson. Read our{" "}
        <Link href="/copyright" className="text-accent underline underline-offset-4">
          copyright notice
        </Link>
        .
      </>
    ),
  },
];

export function Faq() {
  return (
    <section className="border-t border-line bg-white py-20 sm:py-28">
      <Container className="grid gap-12 lg:grid-cols-[1fr_1.6fr]">
        <div data-reveal>
          <SectionLabel index="04">Questions</SectionLabel>
          <h2 className="mt-5 text-[34px] leading-[1.1] sm:text-[42px]">Good to know.</h2>
          <p className="mt-4 text-[15px] text-muted">
            Something else?{" "}
            <Link href="/contact" className="text-accent underline underline-offset-4">
              Write to us
            </Link>
            .
          </p>
        </div>
        <div data-reveal className="border-t border-ink">
          {faqs.map((f) => (
            <details key={f.q} className="group border-b border-line">
              <summary className="flex items-center justify-between gap-6 py-5 text-[17px] font-medium text-ink">
                {f.q}
                <span
                  aria-hidden="true"
                  className="relative size-3 shrink-0 before:absolute before:left-0 before:top-1/2 before:h-px before:w-3 before:bg-ink after:absolute after:left-1/2 after:top-0 after:h-3 after:w-px after:bg-ink after:transition-transform group-open:after:scale-y-0"
                />
              </summary>
              <div className="pb-6 pr-10 text-[15px] leading-relaxed text-muted">{f.a}</div>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
