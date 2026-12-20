import { ButtonLink } from "@/components/ui/button";
import { Container } from "@/components/ui/misc";

export function FinalCta() {
  return (
    <section className="border-t border-line py-20 sm:py-24">
      <Container data-reveal className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-end">
        <h2 className="max-w-2xl text-[36px] leading-[1.08] sm:text-[48px]">
          Your next paper is <em className="italic text-accent">a minute</em> away.
        </h2>
        <div className="flex gap-3">
          <ButtonLink href="/generate" size="lg">
            Build a paper
          </ButtonLink>
          <ButtonLink href="/pricing" variant="secondary" size="lg">
            See pricing
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}
