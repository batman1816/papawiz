import type { Metadata } from "next";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { BuildDemo } from "@/features/landing/BuildDemo";
import { Faq } from "@/features/landing/Faq";
import { homeFaq } from "@/features/landing/faq";
import { Hero, type HeroFact } from "@/features/landing/Hero";
import { LastCall } from "@/features/landing/LastCall";
import { Plans } from "@/features/landing/Plans";
import { homeJsonLd } from "@/features/landing/structured-data";
import { SubjectPicker } from "@/features/landing/SubjectPicker";
import { catalogFacts, subjectLevels } from "@/features/landing/subjects";
import { ThisYou } from "@/features/landing/ThisYou";
import { ThreeThings } from "@/features/landing/ThreeThings";
import { getSubjects } from "@/features/library/data";
import { getUser } from "@/lib/auth";
import { getCatalog, getPublicSettings, getPublicStats } from "@/lib/public-data";

export const metadata: Metadata = {
  title: { absolute: "PapaWiz: Cambridge and Edexcel past papers, and your own exam papers" },
  description:
    "Find real Cambridge and Pearson Edexcel past papers by subject and year, or mix their questions into an exam paper of your own with its mark scheme. Free.",
  alternates: { canonical: "/" },
};

const count = (n: number) => n.toLocaleString("en-US");

export default async function Home() {
  const [user, catalog, settings, stats, subjects] = await Promise.all([getUser(), getCatalog(), getPublicSettings(), getPublicStats(), getSubjects()]);
  const levels = subjectLevels(catalog);
  const have = catalogFacts(catalog);
  const faq = homeFaq({ prices: settings.prices, facts: have });
  const facts: HeroFact[] = stats
    ? [
        { value: count(stats.questions), label: "real questions" },
        { value: count(stats.papers), label: "papers covered" },
        ...(have ? [{ value: String(have.subjects), label: "subjects" }] : []),
      ]
    : [];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: homeJsonLd(faq) }} />
      <SiteHeader />
      <main id="main">
        <Hero facts={facts} />
        <ThreeThings years={have?.years ?? []} />
        <ThisYou />
        <BuildDemo />
        {levels.length ? <SubjectPicker levels={levels} withPapers={(subjects ?? []).map((s) => s.id)} /> : null}
        <Plans prices={settings.prices} signedIn={Boolean(user)} />
        <Faq items={faq} />
        <LastCall />
      </main>
      <SiteFooter />
    </>
  );
}
