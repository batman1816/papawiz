"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[3]!;

// An original sample question (not from a real past paper): 4x + 9 = 37 → x = 7.
const SOURCE = { text: "Solve 4x + 9 = 37.", marks: 2, tag: "algebra · linear equations" };
// Illustrative outputs written by hand for the landing page, each one checked:
// 7(5) − 5 = 30 ✓ · 5(9 − 2) = 35 ✓ · 3 + 2(8) = 19 ✓
const VARIANTS = [
  { tweak: "same level", text: "Solve 7x − 5 = 30.", marks: 2, ans: "x = 5" },
  { tweak: "+ brackets", text: "Solve 5(x − 2) = 35.", marks: 2, ans: "x = 9" },
  { tweak: "in context", text: "A taxi charges £3 plus £2 per km. One ride costs £19. Form and solve an equation to find the distance.", marks: 3, ans: "3 + 2d = 19, d = 8 km" },
];

// Sparkles that fly out of the crystal ball: angle (deg), distance (px), size (px).
const SPARKS: [number, number, number][] = [
  [-90, 150, 30], [-50, 130, 22], [-15, 170, 34], [20, 140, 20], [55, 160, 28], [90, 120, 22],
  [130, 150, 30], [165, 130, 20], [200, 175, 26], [235, 140, 22], [-120, 120, 18], [270, 160, 16],
];

export function WizardChapter() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          // Pin + scrub only where the whole scene fits on screen.
          pinnable: "(min-width: 1024px) and (min-height: 720px)",
        },
        (ctx) => {
          const { motion, pinnable } = ctx.conditions as { motion: boolean; pinnable: boolean };
          if (!motion) return;

          gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: root.current, start: "top 75%" } });

          const stage = root.current!.querySelector<HTMLElement>(".wiz-stage")!;
          const src = stage.querySelector<HTMLElement>(".wiz-source")!;
          const ball = stage.querySelector<HTMLElement>(".wiz-ball")!;
          // offsetLeft/Top ignore transforms, so these stay right however far the timeline has run.
          const cx = (el: HTMLElement) => el.offsetLeft + el.offsetWidth / 2;
          const cy = (el: HTMLElement) => el.offsetTop + el.offsetHeight / 2;

          const tl = gsap.timeline({
            defaults: { ease: "power3.out" },
            scrollTrigger: pinnable
              ? { trigger: stage, start: "top top", end: "+=150%", scrub: 0.6, pin: true, invalidateOnRefresh: true }
              : { trigger: stage, start: "top 70%", invalidateOnRefresh: true },
          });

          tl.from(src, { y: 60, autoAlpha: 0, duration: 0.4 })
            // 1) the wizard reads the question
            .fromTo(".wiz-scan", { xPercent: -100, autoAlpha: 1 }, { xPercent: 100, duration: 0.5, ease: "none" })
            .set(".wiz-scan", { autoAlpha: 0 })
            .from(".wiz-reading", { autoAlpha: 0, y: 8, duration: 0.2 }, "<-0.3")
            // 2) the ball arrives and winds up
            .from(ball, { scale: 0, rotate: -120, duration: 0.45, ease: "back.out(2)" }, "-=0.2")
            .to(".wiz-ball-img", { rotate: 14, duration: 0.06, yoyo: true, repeat: 5, ease: "sine.inOut" })
            .to(src, { borderColor: "rgba(160,123,255,0.9)", boxShadow: "0 0 60px rgba(160,123,255,0.45)", duration: 0.25 }, "<")
            // 3) poof
            .addLabel("poof")
            .fromTo(".wiz-ring", { scale: 0.2, autoAlpha: 1 }, { scale: 3.2, autoAlpha: 0, duration: 0.6, ease: "expo.out" }, "poof")
            .fromTo(
              ".wiz-spark",
              { x: 0, y: 0, scale: 0, autoAlpha: 1, rotate: 0 },
              {
                x: (i) => Math.cos(((SPARKS[i]?.[0] ?? 0) * Math.PI) / 180) * (SPARKS[i]?.[1] ?? 0),
                y: (i) => Math.sin(((SPARKS[i]?.[0] ?? 0) * Math.PI) / 180) * (SPARKS[i]?.[1] ?? 0),
                scale: 1,
                rotate: 180,
                duration: 0.6,
                ease: "expo.out",
              },
              "poof",
            )
            .to(".wiz-spark", { autoAlpha: 0, scale: 0.4, duration: 0.3 }, "poof+=0.45")
            // 4) the question splits into three fresh ones
            .from(
              ".wiz-card",
              {
                x: (_i, el: HTMLElement) => cx(src) - cx(el),
                y: (_i, el: HTMLElement) => cy(src) - cy(el),
                scale: 0.55,
                rotate: (i) => (i - 1) * 14,
                autoAlpha: 0,
                duration: 0.8,
                stagger: 0.1,
                ease: "back.out(1.3)",
              },
              "poof+=0.05",
            )
            .to(src, { borderColor: "rgba(255,255,255,0.1)", boxShadow: "0 0 0 rgba(160,123,255,0)", duration: 0.3 }, "poof+=0.4")
            .from(".wiz-badge", { scale: 0, rotate: -20, duration: 0.35, stagger: 0.08, ease: "back.out(3)" }, "-=0.35")
            .from(".wiz-check", { scale: 0, autoAlpha: 0, duration: 0.3, stagger: 0.08, ease: "back.out(3)" }, "-=0.2")
            .from(".wiz-caption", { y: 20, autoAlpha: 0, duration: 0.35 }, "-=0.1");
          if (pinnable) tl.to({}, { duration: 0.5 }); // a beat to read before the pin lets go
        },
      );
    },
    { scope: root },
  );

  return (
    <section id="wizard" ref={root} className="relative pt-32 md:pt-44">
      <ChapterHead
        chapter={chapter}
        title={<>ran out of<br />questions?</>}
        kicker="premium, coming soon: pick any question and the AI wizard writes fresh ones that test the same skill, with answers and mark schemes. maths answers get checked by an actual calculator, not vibes. always labelled AI, so nobody mistakes them for real past papers."
      />
      <Sticker name="wand" size={104} rotate={18} className="right-[6%] top-24 md:right-[16%] md:top-36" />

      <div className="wiz-stage relative z-10 mx-auto flex max-w-6xl flex-col items-center justify-center gap-5 px-4 py-16 md:min-h-[100svh] md:gap-6 md:px-6 md:py-12">
        <div className="wiz-source relative z-20 w-full max-w-xl overflow-hidden rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
          <span className="wiz-scan pointer-events-none invisible absolute inset-0 bg-gradient-to-r from-transparent via-[var(--color-c4)]/30 to-transparent" aria-hidden="true" />
          <p className="label flex justify-between gap-3 text-white/45">
            <span>source · sample question</span>
            <span className="wiz-reading text-[var(--color-c4)]">skill spotted: linear equations</span>
          </p>
          <p className="mt-3 text-2xl font-semibold leading-snug md:text-3xl">{SOURCE.text}</p>
          <p className="label mt-4 flex justify-between text-white/45">
            <span>{SOURCE.tag}</span>
            <span>[{SOURCE.marks}]</span>
          </p>
        </div>

        <div className="wiz-ball relative flex flex-col items-center gap-1" aria-hidden="true">
          <span className="wiz-ring invisible absolute left-1/2 top-[44px] -ml-[44px] -mt-[44px] h-[88px] w-[88px] rounded-full border-2 border-[var(--color-c4)]" />
          {SPARKS.map(([, , s], i) => (
            <span
              key={i}
              className="wiz-spark invisible absolute left-1/2 top-[44px] leading-none"
              style={{ fontSize: s, marginLeft: -s / 2, marginTop: -s / 2, color: i % 3 === 0 ? "#fff" : i % 3 === 1 ? "var(--color-c4)" : "var(--color-c1)" }}
            >
              ✦
            </span>
          ))}
          <img src="/stickers/crystal.png" alt="" width={88} height={88} className="wiz-ball-img sticker h-[88px] w-[88px]" />
          <span className="label text-[var(--color-c4)]">wizard ×3</span>
        </div>

        <ul className="grid w-full gap-4 md:grid-cols-3" aria-label="three AI-generated variants">
          {VARIANTS.map((v) => (
            <li key={v.text} className="wiz-card relative flex flex-col rounded-3xl border border-[var(--color-c4)]/40 bg-[#120d1f] p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="wiz-badge label rounded-full bg-[var(--color-c4)] px-2.5 py-1 text-black">ai-generated ✦</span>
                <span className="label text-white/50">{v.tweak} · [{v.marks}]</span>
              </div>
              <p className="mt-3 flex-1 text-lg leading-snug">{v.text}</p>
              <p className="label mt-4 flex items-center gap-2 text-[var(--color-c2)]">
                <span className="wiz-check inline-grid h-5 w-5 place-items-center rounded-full bg-[var(--color-c2)] text-[11px] text-black">✓</span>
                answer checked: {v.ans}
              </p>
            </li>
          ))}
        </ul>

        <p className="wiz-caption label text-center text-white/55">same skill. new numbers. never passed off as real past papers.</p>
      </div>
    </section>
  );
}
