import { AccountMenu } from "@/components/site/AccountMenu";
import { SiteFooter } from "@/components/site/SiteFooter";
import { BoardsChapter } from "@/features/landing/BoardsChapter";
import { BuildDemo } from "@/features/landing/BuildDemo";
import { ChapterNav } from "@/features/landing/ChapterNav";
import { FreeChapter } from "@/features/landing/FreeChapter";
import { Hero } from "@/features/landing/Hero";
import { StickerPlay } from "@/features/landing/StickerPlay";
import { SubjectGrid } from "@/features/landing/SubjectGrid";
import { TabChaos } from "@/features/landing/TabChaos";
import { WizardChapter } from "@/features/landing/WizardChapter";
import { YourTurn } from "@/features/landing/YourTurn";
import { getUser } from "@/lib/auth";
import { getCatalog, getPublicSettings } from "@/lib/public-data";

export default async function Home() {
  const [user, catalog, settings] = await Promise.all([getUser(), getCatalog(), getPublicSettings()]);
  return (
    <>
      <a
        href="#build"
        className="label sr-only z-[60] rounded bg-white px-3 py-2 text-black focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        skip to the demo
      </a>
      <ChapterNav account={user ? <AccountMenu email={user.email} compact /> : undefined} />
      <main id="main">
        <Hero />
        <TabChaos />
        <BuildDemo />
        <FreeChapter monthly={settings.prices.premium.monthly} yearly={settings.prices.premium.yearly} />
        <WizardChapter />
        <BoardsChapter />
        <SubjectGrid catalog={catalog} />
        <YourTurn />
      </main>
      <SiteFooter />
      <StickerPlay />
    </>
  );
}
