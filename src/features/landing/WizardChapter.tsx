"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";

const chapter = CHAPTERS[3]!;

const SOURCE = { text: "Solve 4x + 9 = 37.", marks: 2, tag: "algebra · linear equations" };
// Illustrative outputs written by hand for the landing page.
const VARIANTS = [
  { text: "Solve 7x − 5 = 30.", marks: 2, ans: "x = 5" },
  { text: "Solve 3(x + 4) = 27.", marks: 2, ans: "x = 5" },
  { text: "A taxi charges £3 plus £2 per km. A ride costs £19. Form and solve an equation to find the distance.", marks: 3, ans: "8 km" },
];

export function WizardChapter() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: root.current, start: "top 75%" } });
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ scrollTrigger: { trigger: ".wiz-stage", start: "top 70%" } });
        tl.from(".wiz-source", { x: -60, autoAlpha: 0, duration: 0.8, ease: "expo.out" })
          .from(".wiz-ball", { scale: 0, rotate: -90, duration: 0.8, ease: "back.out(2)" }, "-=0.4")
          .to(".wiz-ball", { rotate: 12, yoyo: true, repeat: 3, duration: 0.12, ease: "sine.inOut" })
          .from(".wiz-card", { x: -120, y: 0, scale: 0.6, rotate: -12, autoAlpha: 0, duration: 0.75, stagger: 0.14, ease: "back.out(1.6)" }, "-=0.1")
          .from(".wiz-check", { scale: 0, duration: 0.4, stagger: 0.1, ease: "back.out(3)" }, "-=0.3");
        gsap.to(".wiz-ball img", { y: -10, duration: 1.8, yoyo: true, repeat: -1, ease: "sine.inOut" });
      });
    },
    { scope: root },
  );

  return (
    <section id="wizard" ref={root} className="relative py-32 md:py-44">
      <ChapterHead
        chapter={chapter}
        title={<>ran out of<br />questions?</>}
        kicker="pick any question and the AI wizard writes fresh ones that test the same skill, with answers and mark schemes. maths answers get checked by a real calculator, not vibes. premium only (200 AI credits a month on a shared free AI, so there is a daily limit), and always labelled AI-made so nobody mistakes them for real past papers. AI can be wrong, so check it."
      />

      <div className="wiz-stage relative z-10 mx-auto mt-16 grid max-w-6xl items-center gap-6 px-4 md:grid-cols-[minmax(0,4fr)_auto_minmax(0,6fr)] md:px-6">
        <div className="wiz-source rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
          <p className="label text-white/45">source · past-paper question</p>
          <p className="mt-3 text-2xl font-semibold leading-snug">{SOURCE.text}</p>
          <p className="label mt-4 flex justify-between text-white/45"><span>{SOURCE.tag}</span><span>[{SOURCE.marks}]</span></p>
        </div>

        <div className="wiz-ball mx-auto flex flex-col items-center gap-2">
          <img src="/stickers/crystal.png" alt="" aria-hidden="true" width={120} height={120} className="sticker h-24 w-24 md:h-[120px] md:w-[120px]" />
          <span className="label text-[var(--color-c4)]">generate ×3</span>
        </div>

        <ul className="flex flex-col gap-3">
          {VARIANTS.map((v) => (
            <li key={v.text} className="wiz-card relative rounded-3xl border border-[var(--color-c4)]/40 bg-[var(--color-c4)]/10 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="label rounded-full bg-[var(--color-c4)] px-2.5 py-1 text-black">ai-generated ✦</span>
                <span className="label text-white/50">[{v.marks}]</span>
              </div>
              <p className="mt-3 text-lg leading-snug">{v.text}</p>
              <p className="label mt-3 flex items-center gap-2 text-[var(--color-c2)]">
                <span className="wiz-check inline-block">✓</span> answer checked: {v.ans}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
