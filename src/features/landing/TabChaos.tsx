"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[0]!;

// The study-season browser, as everyone knows it. Illustrative, not real data.
const TABS = [
  { t: "maths_p4_2023_qp.pdf", i: "📄" },
  { t: "mark scheme FINAL (2).pdf", i: "📄" },
  { t: "is integration on paper 2??", i: "🔎" },
  { t: "topic list v3.docx", i: "📝" },
  { t: "past papers by year…", i: "🗂️" },
  { t: "grade boundaries 2022", i: "📊" },
  { t: "physics_ms_nov.pdf", i: "📄" },
  { t: "timer: 1h 30m", i: "⏱️" },
  { t: "notes_REAL_final.pdf", i: "📄" },
  { t: "which syllabus year am i??", i: "🔎" },
  { t: "examiner report.pdf", i: "📄" },
  { t: "lofi beats to cram to", i: "🎧" },
];

// Where each tab lands in the mess (percent of stage, rotation). Fixed so it looks designed.
const SPOTS: [number, number, number][] = [
  [-34, -30, -8], [24, -34, 6], [-8, -12, -3], [36, -6, 10], [-38, 8, 7], [4, 14, -9],
  [30, 26, -5], [-22, 32, 4], [-4, 40, 12], [40, 44, -10], [-40, 46, -6], [16, -2, 3],
];

export function TabChaos() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(
        { motion: "(prefers-reduced-motion: no-preference)", desktop: "(min-width: 768px)" },
        (ctx) => {
          const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
          gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: ".ch-head", start: "top 80%" } });
          if (!motion) {
            gsap.set(".chaos-tab", { autoAlpha: 1 });
            gsap.set(".chaos-one", { autoAlpha: 1, scale: 1 });
            return;
          }
          const spread = desktop ? 1 : 0.62;
          const tabs = gsap.utils.toArray<HTMLElement>(".chaos-tab");
          // 1) Tabs pile in while the stage scrolls up into view...
          gsap.fromTo(
            tabs,
            { xPercent: -50, yPercent: -50, x: 0, y: 0, scale: 0.4, rotate: 0, autoAlpha: 0 },
            {
              autoAlpha: 1,
              scale: 1,
              x: (i) => `${(SPOTS[i]?.[0] ?? 0) * spread}vw`,
              y: (i) => `${(SPOTS[i]?.[1] ?? 0) * 0.62}vh`,
              rotate: (i) => SPOTS[i]?.[2] ?? 0,
              stagger: 0.05,
              ease: "power3.out",
              scrollTrigger: { trigger: ".chaos-stage", start: "top 85%", end: "top 5%", scrub: 0.6 },
            },
          );
          // 2) ...then the stage pins and the mess collapses into one tab.
          const tl = gsap.timeline({
            defaults: { ease: "power3.inOut" },
            scrollTrigger: { trigger: ".chaos-stage", start: "top top", end: "+=95%", scrub: 0.8, pin: true },
          });
          tl.to({}, { duration: 0.3 })
            .to(".chaos-caption-1", { autoAlpha: 0, y: -20, duration: 0.3 }, 0.3)
            .to(tabs, { x: 0, y: 0, rotate: 0, scale: 0.3, autoAlpha: 0, stagger: { each: 0.02, from: "random" }, duration: 0.8 }, 0.35)
            .fromTo(".chaos-one", { scale: 0.2, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, ease: "back.out(2)", duration: 0.6 }, 1.0)
            .fromTo(".chaos-caption-2", { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: 0.4 }, 1.15)
            .to({}, { duration: 0.4 });
        },
      );
    },
    { scope: root },
  );

  return (
    <section id="tab-chaos" ref={root} className="relative pt-32 md:pt-44">
      <div className="ch-head">
        <ChapterHead
          chapter={chapter}
          title={<>12 tabs.<br />0 papers.</>}
          kicker="making a practice paper today = hunting pdfs, copy-pasting questions, adding up marks by hand, then losing the mark scheme. we fixed that."
        />
      </div>

      <div className="chaos-stage relative h-[100svh] overflow-hidden">
        <Sticker name="melting" size={110} rotate={-10} className="left-[4%] top-[8%] md:left-[8%]" />
        <Sticker name="clock" size={84} rotate={14} className="bottom-[10%] right-[6%]" />

        <p className="chaos-caption-1 label absolute left-1/2 top-[14%] -translate-x-1/2 text-[var(--color-c1)]">this you?</p>

        <ul aria-label="A messy set of study tabs" className="absolute left-1/2 top-1/2 h-0 w-0">
          {TABS.map((tab) => (
            <li
              key={tab.t}
              className="chaos-tab invisible absolute left-0 top-0 flex w-max items-center gap-2 rounded-xl border border-white/15 bg-[#161616] px-4 py-3 text-sm text-white/85 shadow-[0_12px_30px_rgba(0,0,0,0.6)] md:text-base"
            >
              <span aria-hidden="true">{tab.i}</span>
              {tab.t}
              <span aria-hidden="true" className="ml-2 text-white/30">×</span>
            </li>
          ))}
        </ul>

        <div className="chaos-one invisible absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-6">
          <div className="flex items-center gap-3 rounded-2xl border-2 border-[var(--color-c1)] bg-[#111] px-6 py-4 text-xl font-semibold shadow-[0_0_60px_rgba(255,217,61,0.35)] md:text-2xl">
            <img src="/stickers/sparkles.png" alt="" width={34} height={34} />
            papawiz: 1 tab. full paper. mark scheme included.
          </div>
          <p className="chaos-caption-2 label text-[var(--color-c1)]">now it&apos;s one tab ✓</p>
        </div>
      </div>
    </section>
  );
}
