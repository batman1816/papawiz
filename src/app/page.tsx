import { Faq } from "@/features/home/Faq";
import { FinalCta } from "@/features/home/FinalCta";
import { Hero } from "@/features/home/Hero";
import { HowItWorks } from "@/features/home/HowItWorks";
import { PlansTeaser } from "@/features/home/PlansTeaser";
import { Reveal } from "@/features/home/Reveal";
import { SubjectIndex } from "@/features/home/SubjectIndex";
import { getCatalog, getPublicSettings, getPublicStats } from "@/lib/public-data";

export default async function HomePage() {
  const [catalog, stats, settings] = await Promise.all([getCatalog(), getPublicStats(), getPublicSettings()]);
  return (
    <>
      <Hero stats={stats} />
      <Reveal>
        <HowItWorks />
        <SubjectIndex catalog={catalog} />
        <PlansTeaser prices={settings.prices} />
        <Faq />
        <FinalCta />
      </Reveal>
    </>
  );
}
