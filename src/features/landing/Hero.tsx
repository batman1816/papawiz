import { ButtonLink } from "@/components/ui/button";
import { WRAP } from "./Section";
import { Sticker } from "./Sticker";

export type HeroFact = { value: string; label: string };

/** What PapaWiz is, in one screen. Server-rendered text with nothing to wait for. */
export function Hero({ facts }: { facts: HeroFact[] }) {
  return (
    <section aria-labelledby="hero-title" className={`${WRAP} relative flex min-h-[min(calc(100svh-4rem),46rem)] flex-col justify-between gap-8 pb-6 pt-8 sm:min-h-[min(calc(100svh-4.5rem),36rem)] lg:min-h-[min(calc(100svh-4.5rem),56rem)] md:pt-10`}>
      <div className="relative">
        <h1 id="hero-title" className="mega -ml-[0.045em] text-[clamp(4.5rem,25.5vw,9.5rem)] leading-[0.82] text-white sm:text-[min(17.2vw,17.5rem,34svh)]">
          past <br className="sm:hidden" />
          papers, <br />
          sorted.
        </h1>
        <div className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto">
          <Sticker name="books" size={190} rotate={-8} className="right-[1%] top-[-3%] w-[104px]! sm:bottom-[2%] sm:right-[23%] sm:top-auto sm:w-[clamp(110px,14vw,220px)]!" />
          <Sticker name="hundred" size={150} rotate={12} delay={90} className="bottom-[-27%] right-[3%] w-[80px]! max-[380px]:hidden sm:bottom-[12%] sm:right-[8%] sm:w-[clamp(84px,10.5vw,170px)]!" />
          <Sticker name="pencil" size={110} rotate={-16} delay={180} className="bottom-[-6%] right-[17%] w-[clamp(64px,7vw,110px)]! max-sm:hidden" />
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <p className="max-w-[42rem] text-[19px] leading-snug text-white/85 md:text-[22px]">
          Find real Cambridge and Edexcel past papers by subject and year, or mix their questions into a paper of your own. Free, no cap.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/past-papers" size="lg">
            find past papers
          </ButtonLink>
          <ButtonLink href="/generate" size="lg" variant="secondary" className="border-white/45! bg-black!">
            make a paper
          </ButtonLink>
        </div>
      </div>

      {facts.length ? (
        <div className="flex items-center justify-between gap-x-8 border-t border-white/15 pt-4">
          <dl className="flex flex-1 justify-between gap-x-8 text-[15px] text-white/70 sm:justify-start">
            {facts.map((f) => (
              <div key={f.label} className="flex flex-col-reverse sm:flex-row-reverse sm:items-baseline sm:gap-1.5">
                <dt>{f.label}</dt>
                <dd className="text-lg font-bold tabular-nums leading-tight text-white sm:text-[15px]">{f.value}</dd>
              </div>
            ))}
          </dl>
          {/* only a mouse can drag them, see Sticker */}
          <p className="label hidden text-white/55 md:pointer-fine:block">drag the stickers. we won&apos;t judge</p>
        </div>
      ) : null}
    </section>
  );
}
