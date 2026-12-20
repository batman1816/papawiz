import Link from "next/link";
import { Container, SectionLabel } from "@/components/ui/misc";
import type { Prices } from "@/lib/public-data";
import { PlanCards } from "./Plans";

export function PlansTeaser({ prices }: { prices: Prices }) {
  return (
    <section className="border-t border-line py-20 sm:py-28">
      <Container>
        <div data-reveal className="grid gap-6 lg:grid-cols-[1fr_1.2fr] lg:items-end">
          <div>
            <SectionLabel index="03">Pricing</SectionLabel>
            <h2 className="mt-5 text-[34px] leading-[1.1] sm:text-[42px]">Free to build. Premium to brand.</h2>
          </div>
          <p className="max-w-xl text-[15px] leading-relaxed text-muted lg:justify-self-end">
            Building and downloading papers is free for everyone, with no limits. Premium removes the watermark and
            puts your institution&apos;s name on the paper.{" "}
            <Link href="/pricing" className="text-accent underline underline-offset-4">
              Compare plans
            </Link>
          </p>
        </div>
        <div data-reveal className="mt-14">
          <PlanCards prices={prices} />
        </div>
      </Container>
    </section>
  );
}
