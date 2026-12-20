"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { Sticker } from "./Sticker";

export function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        // Each word rises out of its own mask. The silver gradient lives on the word
        // itself, so it survives the transform (splitting into letters would break it).
        tl.from(".hero-word", { yPercent: 105, duration: 1.2, stagger: 0.12 })
          .from(".hero-sticker [data-sticker]", { scale: 0, rotate: -40, duration: 0.9, stagger: 0.08, ease: "back.out(2.2)" }, 0.35)
          .from(".hero-sub > *", { y: 18, autoAlpha: 0, duration: 0.7, stagger: 0.08 }, 0.6);

        // Words drift apart slightly as you scroll away, like the reference.
        gsap.to(".hero-line-1", { xPercent: -6, ease: "none", scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true } });
        gsap.to(".hero-line-2", { xPercent: 6, ease: "none", scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true } });
      });
    },
    { scope: root },
  );

  return (
    <section id="intro" ref={root} className="relative flex min-h-[100svh] flex-col items-center justify-center overflow-hidden px-4 pt-24 pb-20">
      <h1 className="mega relative z-10 select-none text-center text-[clamp(4.6rem,19vw,19rem)]">
        <span className="hero-line-1 block overflow-hidden pb-[0.18em]"><span className="hero-word chrome block">paper</span></span>
        <span className="hero-line-2 -mt-[0.16em] block overflow-hidden pb-[0.2em]"><span className="hero-word chrome block">wizardry</span></span>
        <span className="sr-only">: PapaWiz builds exam papers from real past-paper questions</span>
      </h1>

      <div className="hero-sticker pointer-events-none absolute inset-0 z-20">
        <Sticker name="wand" size={132} rotate={-14} className="left-[6%] top-[16%] md:left-[13%] md:top-[14%]" />
        <Sticker name="hundred" size={120} rotate={12} className="right-[4%] top-[17%] scale-75 md:right-[11%] md:top-[50%] md:scale-100" />
        <Sticker name="memo" size={92} rotate={-8} className="bottom-[16%] left-[8%] hidden md:block" />
        <Sticker name="sparkles" size={70} rotate={8} className="right-[22%] top-[14%] hidden md:block" />
      </div>

      <div className="hero-sub relative z-10 mt-8 flex max-w-xl flex-col items-center gap-6 text-center md:mt-10">
        <p className="text-lg leading-snug text-white/90 md:text-[22px]">
          build <strong className="font-bold text-white">real exam papers</strong> from real past-paper questions.
          pick a syllabus, topics, marks &amp; difficulty. free, unlimited, no cap.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <a href="/generate" className="rounded-full bg-[var(--color-c6)] px-7 py-3.5 text-base font-bold text-black transition-transform hover:-translate-y-0.5">
            build a paper ↗
          </a>
          <a href="#tab-chaos" className="label rounded-full border border-white/15 px-5 py-3.5 text-white/75 transition-colors hover:bg-white/5 hover:text-white">
            start scrolling ↓
          </a>
        </div>
      </div>

      <div className="label absolute inset-x-0 bottom-0 flex items-center justify-between px-4 py-4 text-white/45 md:px-6">
        <span>© 2026 papawiz</span>
        <span className="hidden sm:inline">drag the stickers. we won&apos;t judge</span>
        <span>free forever for past papers</span>
      </div>
    </section>
  );
}
