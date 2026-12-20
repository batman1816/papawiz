"use client";

import { useRef } from "react";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";

const chapter = CHAPTERS[4]!;

const ROW_A = ["igcse", "o level", "as & a level", "cambridge", "edexcel"];
const ROW_B = ["international gcse", "international a level", "0580", "4ma1", "9709", "your syllabus"];
const STICK = ["books", "cap", "dna", "testtube", "ruler", "brain", "owl", "bulb"];

function Row({ words, dir, outlined }: { words: string[]; dir: 1 | -1; outlined?: boolean }) {
  const items = [...words, ...words];
  return (
    <div className="marquee-row flex w-max items-center gap-10 py-3" data-dir={dir}>
      {items.map((w, i) => (
        <span key={`${w}-${i}`} className="flex items-center gap-10">
          <span
            className="mega whitespace-nowrap text-[clamp(3.5rem,9vw,8rem)]"
            style={outlined ? { color: "transparent", WebkitTextStroke: "2px var(--color-c5)" } : { color: "#fff" }}
          >
            {w}
          </span>
          <img src={`/stickers/${STICK[i % STICK.length]}.png`} alt="" aria-hidden="true" width={72} height={72} className="sticker h-14 w-14 md:h-[72px] md:w-[72px]" />
        </span>
      ))}
    </div>
  );
}

export function BoardsChapter() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: root.current, start: "top 75%" } });
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.utils.toArray<HTMLElement>(".marquee-row").forEach((row) => {
          const dir = Number(row.dataset.dir);
          // Loop: content is doubled, so moving by half its width is seamless.
          const tween = gsap.fromTo(row, { xPercent: dir === 1 ? 0 : -50 }, { xPercent: dir === 1 ? -50 : 0, duration: 38, ease: "none", repeat: -1 });
          // Scrolling fast speeds the marquee up; it eases back when you stop.
          ScrollTrigger.create({
            trigger: root.current,
            start: "top bottom",
            end: "bottom top",
            onUpdate: (self) => {
              const boost = 1 + Math.min(Math.abs(self.getVelocity()) / 350, 6);
              gsap.timeline({ overwrite: true })
                .to(tween, { timeScale: boost, duration: 0.15 })
                .to(tween, { timeScale: 1, duration: 1.2, ease: "power2.out" });
            },
          });
        });
      });
    },
    { scope: root },
  );

  return (
    <section id="boards" ref={root} className="relative overflow-hidden py-32 md:py-44">
      <ChapterHead
        chapter={chapter}
        title={<>your board.<br />your syllabus.</>}
        kicker="cambridge + pearson edexcel: the subjects students in bangladesh actually sit, with papers from 2021 to 2025. every question is matched to its exact syllabus, so you don't revise stuff that isn't even on your exam. more boards dropping board by board."
      />
      <div className="relative z-10 mt-16 -rotate-2 border-y border-white/10 bg-black/60 py-4">
        <Row words={ROW_A} dir={1} />
        <Row words={ROW_B} dir={-1} outlined />
      </div>
    </section>
  );
}
