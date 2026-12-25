"use client";

import { useRef, useState } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[5]!;

const BURST: { n: string; x: number; y: number; r: number; s: number }[] = [
  { n: "rocket", x: -38, y: -30, r: -18, s: 110 },
  { n: "party", x: 36, y: -34, r: 14, s: 100 },
  { n: "fire", x: -44, y: 18, r: 10, s: 92 },
  { n: "starstruck", x: 42, y: 22, r: -12, s: 104 },
  { n: "hundred", x: -30, y: 36, r: 6, s: 80 },
  { n: "check", x: 30, y: 38, r: -6, s: 78 },
  { n: "exploding", x: 0, y: -42, r: 0, s: 86 },
  { n: "ghost", x: -20, y: -38, r: -10, s: 70 },
  { n: "target", x: 22, y: -14, r: 12, s: 74 },
  { n: "sparkles", x: -42, y: -6, r: -8, s: 72 },
];

const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  c: ["var(--color-c1)", "var(--color-c2)", "var(--color-c3)", "var(--color-c4)", "var(--color-c5)", "var(--color-c6)"][i % 6],
  w: i % 3 === 0 ? 10 : 7,
  h: i % 3 === 0 ? 10 : 18,
  round: i % 4 === 0,
}));

const PAPER_LINES: Record<number, string> = {
  0: "psst: drag any sticker on this page onto the paper.",
  1: "decorated. a paper with a sticker just hits different.",
  2: "two stickers. this paper is now premium (it isn't).",
};

/** True when the centre of `el` sits inside `box`. */
function lands(el: Element, box: DOMRect) {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  return x > box.left && x < box.right && y > box.top && y < box.bottom;
}

export function YourTurn() {
  const root = useRef<HTMLElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const burstTl = useRef<gsap.core.Timeline | null>(null);
  const [onPaper, setOnPaper] = useState(0);
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");

  const { contextSafe } = useGSAP(
    (_ctx, safe) => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ scrollTrigger: { trigger: root.current, start: "top 60%" } });
        tl.from(".turn-word", { yPercent: 100, autoAlpha: 0, duration: 1, stagger: 0.12, ease: "expo.out" })
          .add("boom", 0.25)
          .fromTo(".turn-flash", { scale: 0, autoAlpha: 0.9 }, { scale: 9, autoAlpha: 0, duration: 0.9, ease: "expo.out" }, "boom")
          .fromTo(
            ".confetti i",
            { x: 0, y: 0, rotate: 0, autoAlpha: 1, scale: 1 },
            {
              x: () => gsap.utils.random(-46, 46) + "vw",
              y: () => gsap.utils.random(-46, 30) + "vh",
              rotate: () => gsap.utils.random(-540, 540),
              duration: 1.4,
              ease: "expo.out",
            },
            "boom",
          )
          .to(".confetti i", { y: "+=30vh", autoAlpha: 0, duration: 1.2, ease: "power1.in", stagger: 0.01 }, "boom+=1")
          .fromTo(
            ".burst [data-sticker]",
            { x: 0, y: 0, scale: 0, rotate: 0 },
            {
              x: (i) => `${BURST[i]?.x ?? 0}vw`,
              y: (i) => `${BURST[i]?.y ?? 0}vh`,
              rotate: (i) => BURST[i]?.r ?? 0,
              scale: 1,
              duration: 1.1,
              stagger: 0.035,
              ease: "expo.out",
            },
            "boom",
          )
          .fromTo(".turn-head", { rotate: 0 }, { rotate: -2, duration: 0.07, yoyo: true, repeat: 5, ease: "sine.inOut" }, "boom")
          .from(".turn-cta > *", { y: 20, autoAlpha: 0, duration: 0.6, stagger: 0.1 }, 0.7)
          .from(".turn-paper", { y: 80, rotate: 12, autoAlpha: 0, duration: 0.9, ease: "back.out(1.6)" }, 0.9);
        burstTl.current = tl;
      });
      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.set(".burst [data-sticker]", { x: (i) => `${BURST[i]?.x ?? 0}vw`, y: (i) => `${BURST[i]?.y ?? 0}vh`, rotate: (i) => BURST[i]?.r ?? 0 });
      });

      // Easter egg: count stickers that get dragged (or thrown) onto the paper.
      const stuck = new Set<Element>();
      let held: Element | null = null;
      const check = safe!(() => {
        const box = paper.current?.getBoundingClientRect();
        if (!held || !box) return;
        const before = stuck.size;
        if (lands(held, box)) stuck.add(held);
        else stuck.delete(held);
        if (stuck.size !== before) setOnPaper(stuck.size);
        if (stuck.size > before && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          gsap.fromTo(".turn-paper-card", { rotate: -4 }, { rotate: 3, duration: 0.5, ease: "elastic.out(1.2, 0.3)" });
          gsap.fromTo(".turn-plus", { y: 0, autoAlpha: 1, scale: 0.6 }, { y: -50, autoAlpha: 0, scale: 1.3, duration: 0.9, ease: "power2.out" });
        }
      });
      const timers: number[] = [];
      const down = (e: PointerEvent) => {
        held = (e.target as Element | null)?.closest?.("[data-drag]") ?? null;
      };
      const up = () => {
        if (!held) return;
        check();
        timers.push(window.setTimeout(check, 900)); // after a throw settles
      };
      document.addEventListener("pointerdown", down, true);
      document.addEventListener("pointerup", up, true);
      return () => {
        document.removeEventListener("pointerdown", down, true);
        document.removeEventListener("pointerup", up, true);
        timers.forEach((t) => window.clearTimeout(t));
      };
    },
    { scope: root },
  );

  const again = contextSafe(() => {
    burstTl.current?.restart();
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/`);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    window.setTimeout(() => setCopied("idle"), 2400);
  };

  const line = PAPER_LINES[onPaper] ?? `${onPaper} stickers. certified sticker paper. imagine what you'll do with the real app.`;

  return (
    <section id="your-turn" ref={root} className="relative flex min-h-[100svh] flex-col items-center justify-center overflow-hidden px-4 py-32">
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-0 w-0" aria-hidden="true">
        <span className="turn-flash invisible absolute -left-20 -top-20 h-40 w-40 rounded-full bg-[radial-gradient(circle,var(--color-c6)_0%,transparent_70%)]" />
      </div>
      <div className="confetti pointer-events-none absolute left-1/2 top-1/2 z-10 h-0 w-0" aria-hidden="true">
        {CONFETTI.map((c, i) => (
          <i key={i} className="invisible absolute block" style={{ width: c.w, height: c.h, background: c.c, borderRadius: c.round ? 999 : 2 }} />
        ))}
      </div>
      <div className="burst pointer-events-none absolute left-1/2 top-1/2 z-20 h-0 w-0">
        {BURST.map((b) => (
          <Sticker key={b.n} name={b.n} size={b.s} className="-ml-10 -mt-10" />
        ))}
      </div>

      <p className="label relative z-10 mb-6 rounded-full border px-3 py-1" style={{ borderColor: chapter.color, color: chapter.color }}>
        chapter {chapter.n} · {chapter.label}
      </p>
      <h2 className="turn-head mega relative z-10 text-center text-[clamp(4rem,15vw,15rem)]">
        <span className="block overflow-hidden pb-[0.05em]"><span className="turn-word chrome block">go make</span></span>
        <span className="block overflow-hidden pb-[0.05em]"><span className="turn-word chrome block">a paper.</span></span>
      </h2>

      <div className="turn-cta relative z-10 mt-10 flex flex-col items-center gap-4 sm:flex-row sm:flex-wrap sm:justify-center">
        <a href="#build" className="rounded-full bg-[var(--color-c6)] px-8 py-4 text-lg font-bold text-black transition-transform hover:-translate-y-0.5">
          try the demo ↑
        </a>
        <span className="label rounded-full border border-white/15 px-5 py-4 text-white/70">full app dropping soon 👀</span>
        <button
          type="button"
          onClick={copy}
          className="label rounded-full border border-white/15 px-5 py-4 text-white/70 transition-colors hover:border-[var(--color-c6)] hover:text-white"
        >
          {copied === "ok" ? "link copied ✓ send it" : copied === "fail" ? "copy blocked: papawiz.vercel.app" : "copy link for the group chat 🔗"}
        </button>
      </div>
      <p className="sr-only" aria-live="polite">{copied === "ok" ? "link copied" : ""}</p>

      <div className="turn-paper relative z-10 mt-14 flex flex-col items-center gap-3">
        <div
          ref={paper}
          className="turn-paper-card relative h-48 w-40 rotate-3 rounded-lg bg-white p-4 text-black shadow-[0_24px_60px_rgb(0_0_0/0.6)] md:h-56 md:w-44"
          aria-hidden="true"
        >
          <p className="label text-[9px] text-black/50">your_paper.pdf</p>
          <span className="mt-3 block h-1.5 w-3/4 rounded bg-black/15" />
          <span className="mt-2 block h-1.5 w-1/2 rounded bg-black/15" />
          <span className="mt-4 block h-1.5 w-2/3 rounded bg-black/15" />
          <span className="mt-2 block h-1.5 w-3/5 rounded bg-black/15" />
          <span className="mt-4 block h-1.5 w-1/2 rounded bg-black/15" />
          <span className="mt-2 block h-1.5 w-2/5 rounded bg-black/15" />
          <span className="turn-plus invisible absolute -right-3 -top-3 rounded-full bg-[var(--color-c6)] px-2 py-0.5 font-bold text-black">+1</span>
        </div>
        <p className="label max-w-[18rem] text-center text-white/55" aria-live="polite">{line}</p>
        <button type="button" onClick={again} className="label text-white/40 underline decoration-dotted motion-reduce:hidden underline-offset-4 hover:text-white">
          boom again ↺
        </button>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="label border-t border-white/10 px-4 py-8 text-white/40 md:px-6">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <span>© 2026 papawiz</span>
        <span>real past papers. AI questions always labelled. demo questions are original samples.</span>
        <span>not affiliated with any exam board.</span>
        <a className="hover:text-white" href="https://github.com/microsoft/fluentui-emoji" target="_blank" rel="noreferrer">
          3d emoji: microsoft fluent emoji (mit)
        </a>
      </div>
    </footer>
  );
}
