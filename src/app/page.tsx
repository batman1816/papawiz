import { ChapterNav } from "@/features/landing/ChapterNav";
import { Hero } from "@/features/landing/Hero";
import { TabChaos } from "@/features/landing/TabChaos";
import { BuildDemo } from "@/features/landing/BuildDemo";
import { FreeChapter } from "@/features/landing/FreeChapter";
import { WizardChapter } from "@/features/landing/WizardChapter";
import { BoardsChapter } from "@/features/landing/BoardsChapter";
import { YourTurn, Footer } from "@/features/landing/YourTurn";
import { StickerPlay } from "@/features/landing/StickerPlay";

const SITE_URL = "https://papawiz.vercel.app";

/** What search engines read about the product. Honest: free past-paper builder, app not out yet. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "PapaWiz",
  url: SITE_URL,
  description: "Build exam papers from real past-paper questions. Pick a syllabus, topics, marks and difficulty. Free and unlimited.",
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <a href="#main" className="skip-link label">skip to content</a>
      <a href="#build" className="skip-link label">skip to the demo</a>
      <ChapterNav />
      <main id="main" tabIndex={-1}>
        <Hero />
        <TabChaos />
        <BuildDemo />
        <FreeChapter />
        <WizardChapter />
        <BoardsChapter />
        <YourTurn />
      </main>
      <Footer />
      <StickerPlay />
    </>
  );
}
