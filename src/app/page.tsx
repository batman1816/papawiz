import { ChapterNav } from "@/features/landing/ChapterNav";
import { Hero } from "@/features/landing/Hero";
import { TabChaos } from "@/features/landing/TabChaos";
import { BuildDemo } from "@/features/landing/BuildDemo";
import { FreeChapter } from "@/features/landing/FreeChapter";
import { WizardChapter } from "@/features/landing/WizardChapter";
import { BoardsChapter } from "@/features/landing/BoardsChapter";
import { YourTurn, Footer } from "@/features/landing/YourTurn";
import { StickerPlay } from "@/features/landing/StickerPlay";

export default function Home() {
  return (
    <>
      <a href="#build" className="label sr-only z-[60] rounded bg-white px-3 py-2 text-black focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        skip to the demo
      </a>
      <ChapterNav />
      <main>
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
