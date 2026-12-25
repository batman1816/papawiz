import { ButtonLink } from "@/components/ui/button";
import { WRAP } from "./Section";
import { Sticker } from "./Sticker";

export function LastCall() {
  return (
    <section aria-labelledby="last-title" className={`${WRAP} pb-10 pt-8`}>
      <div className="relative flex flex-col items-start gap-x-10 gap-y-7 rounded-3xl bg-c1 p-6 text-black sm:px-10 sm:py-8 md:flex-row md:items-center md:justify-between">
        <h2 id="last-title" className="mega text-[clamp(3rem,7.4vw,7rem)] leading-[0.84]">
          your next <br />
          paper is here.
        </h2>
        <Sticker name="rocket" size={150} rotate={10} className="right-5 top-[-34px] w-[84px]! md:bottom-auto md:right-[32%] md:top-[-30px] md:w-[clamp(100px,11vw,150px)]!" />
        <ButtonLink href="/past-papers" size="lg" className="bg-black! text-white! focus-visible:outline-black">
          find past papers
        </ButtonLink>
      </div>
    </section>
  );
}
