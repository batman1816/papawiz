"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[5]!;

const BURST: { n: string; x: number; y: number; r: number; s: number }[] = [
  { n: "rocket", x: -38, y: -30, r: -18, s: 110 },
  { n: "party", x: 36, y: -34, r: 14, s: 100 },
  { n: "fire", x: -44, y: 22, r: 10, s: 92 },
  { n: "starstruck", x: 42, y: 26, r: -12, s: 104 },
  { n: "brain", x: -18, y: 40, r: 6, s: 80 },
  { n: "check", x: 20, y: 42, r: -6, s: 78 },
  { n: "exploding", x: 0, y: -44, r: 0, s: 86 },
  { n: "ghost", x: -34, y: -22, r: -10, s: 70 },
  { n: "target", x: 38, y: 8, r: 12, s: 74 },
];

export function YourTurn() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ scrollTrigger: { trigger: root.current, start: "top 65%" } });
        tl.from(".turn-word", { yPercent: 100, autoAlpha: 0, duration: 1, stagger: 0.12, ease: "expo.out" })
          .fromTo(
            ".burst [data-sticker]",
            { x: 0, y: 0, scale: 0, rotate: 0 },
            {
              x: (i) => `${BURST[i]?.x ?? 0}vw`,
              y: (i) => `${BURST[i]?.y ?? 0}vh`,
              rotate: (i) => BURST[i]?.r ?? 0,
              scale: 1,
              duration: 1.1,
              stagger: 0.04,
              ease: "expo.out",
            },
            0.2,
          )
          .from(".turn-cta > *", { y: 20, autoAlpha: 0, duration: 0.6, stagger: 0.1 }, 0.6);
      });
      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.set(".burst [data-sticker]", { x: (i) => `${BURST[i]?.x ?? 0}vw`, y: (i) => `${BURST[i]?.y ?? 0}vh`, rotate: (i) => BURST[i]?.r ?? 0 });
      });
    },
    { scope: root },
  );

  return (
    <section id="your-turn" ref={root} className="relative flex min-h-[100svh] flex-col items-center justify-center overflow-hidden px-4 py-32">
      <div className="burst pointer-events-none absolute left-1/2 top-1/2 z-20 h-0 w-0">
        {BURST.map((b) => (
          <Sticker key={b.n} name={b.n} size={b.s} className="-ml-10 -mt-10" />
        ))}
      </div>

      <p className="label mb-6 rounded-full border px-3 py-1" style={{ borderColor: chapter.color, color: chapter.color }}>
        chapter {chapter.n} · {chapter.label}
      </p>
      <h2 className="mega relative z-10 text-center text-[clamp(4rem,15vw,15rem)]">
        <span className="block overflow-hidden pb-[0.05em]"><span className="turn-word chrome block">go make</span></span>
        <span className="block overflow-hidden pb-[0.05em]"><span className="turn-word chrome block">a paper.</span></span>
      </h2>
      <div className="turn-cta relative z-10 mt-10 flex flex-col items-center gap-4 sm:flex-row">
        <a href="#build" className="rounded-full bg-[var(--color-c6)] px-8 py-4 text-lg font-bold text-black transition-transform hover:-translate-y-0.5">
          try the demo ↑
        </a>
        <span className="label rounded-full border border-white/15 px-5 py-4 text-white/70">full app dropping soon 👀</span>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="label border-t border-white/10 px-4 py-8 text-white/40 md:px-6">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <span>© 2026 papawiz</span>
        <span>real past papers. AI questions always labelled.</span>
        <a className="hover:text-white" href="https://github.com/microsoft/fluentui-emoji" target="_blank" rel="noreferrer">
          3d emoji: microsoft fluent emoji (mit)
        </a>
      </div>
    </footer>
  );
}
