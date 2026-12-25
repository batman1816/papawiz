"use client";

import { useRef } from "react";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[0]!;

// The study-season browser, as everyone knows it. Illustrative and generic on purpose.
const TABS = [
  { t: "past paper 2019 (3).pdf", i: "📄" },
  { t: "mark scheme??", i: "🔎" },
  { t: "yt: revise ALL of chem in 10 min", i: "▶️" },
  { t: "paper 2 FINAL final (1).pdf", i: "📄" },
  { t: "grade boundaries 2022", i: "📊" },
  { t: "how many marks is a 6 marker", i: "🔎" },
  { t: "topic list v3.docx", i: "📝" },
  { t: "notes_REAL_final.pdf", i: "📄" },
  { t: "timer: 1h 30m", i: "⏱️" },
  { t: "examiner report (unread).pdf", i: "📄" },
  { t: "lofi beats to cram to", i: "🎧" },
  { t: "which syllabus year am i??", i: "🔎" },
];

// Where each tab lands in the mess (vw, vh from centre, rotation). Fixed so it looks designed.
const SPOTS: [number, number, number][] = [
  [-30, -26, -8], [22, -30, 6], [-6, -14, -3], [32, -8, 10], [-34, 4, 7], [6, 6, -9],
  [28, 22, -5], [-20, 24, 4], [-2, 34, 11], [34, 36, -10], [-36, 38, -6], [14, -20, 3],
];

// Little sparks that burst out of the papawiz pill when it lands.
const BURST = Array.from({ length: 10 }, (_, i) => (i / 10) * Math.PI * 2);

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

          const tabs = gsap.utils.toArray<HTMLElement>(".chaos-tab");
          const counter = root.current?.querySelector<HTMLElement>(".chaos-count");
          const meter = root.current?.querySelector<HTMLElement>(".chaos-meter");
          const xs = desktop ? 1 : 0.55;
          const ys = desktop ? 0.62 : 0.5;
          const place = {
            xPercent: -50,
            yPercent: -50,
            x: (i: number) => `${(SPOTS[i]?.[0] ?? 0) * xs}vw`,
            y: (i: number) => `${(SPOTS[i]?.[1] ?? 0) * ys}vh`,
            rotate: (i: number) => SPOTS[i]?.[2] ?? 0,
          };

          if (!motion) {
            // Still picture: the mess, faded, with the one tab on top.
            gsap.set(tabs, { ...place, autoAlpha: 0.28 });
            gsap.set(".chaos-one, .chaos-caption-2", { autoAlpha: 1 });
            if (counter) counter.textContent = "12";
            return;
          }

          gsap.set(tabs, { ...place, scale: 0.3, autoAlpha: 0 });
          const n = { open: 0 };
          const showCount = () => {
            const v = Math.round(n.open);
            if (counter) counter.textContent = String(v).padStart(2, "0");
            if (meter) meter.dataset.level = v >= 10 ? "hot" : v >= 6 ? "warm" : "ok";
          };

          // The stage pins for a while; the story plays as you scroll through it.
          const pin = ScrollTrigger.create({ trigger: ".chaos-stage", start: "top top", end: desktop ? "+=200%" : "+=170%", pin: true });

          const tl = gsap.timeline({
            defaults: { ease: "power3.out" },
            // Starts before the pin, so the first tabs are already piling up as the stage arrives.
            scrollTrigger: { trigger: ".chaos-stage", start: "top 65%", end: () => pin.end, scrub: 0.6 },
          });

          // 1) Tabs pop open one by one, each overshooting into its spot. The counter climbs.
          tl.to(tabs, { scale: 1, autoAlpha: 1, duration: 0.35, ease: "back.out(2.6)", stagger: 0.16 }, 0)
            .to(n, { open: 12, duration: 0.16 * 11 + 0.35, ease: "none", onUpdate: showCount }, 0)
            // 2) Peak chaos: everything shakes and the ram warning shows up.
            .fromTo(".chaos-ram", { autoAlpha: 0, scale: 0.6, rotate: -6 }, { autoAlpha: 1, scale: 1, rotate: -3, duration: 0.3, ease: "back.out(3)" }, 1.75)
            .to(".chaos-pile", { keyframes: { x: [0, -10, 9, -7, 6, -3, 0], rotate: [0, -0.6, 0.6, -0.4, 0.3, 0] }, duration: 0.5, ease: "none" }, 1.9)
            .to(".chaos-caption-1", { autoAlpha: 0, y: -16, duration: 0.25 }, 2.35)
            // 3) The close-tab flurry: every × lights up, then the tabs get yeeted in random order.
            .to(".chaos-x", { backgroundColor: "#ff4d4d", color: "#000", scale: 1.35, duration: 0.15, stagger: { each: 0.03, from: "random" } }, 2.45)
            .to(
              tabs,
              {
                scale: 0.4,
                autoAlpha: 0,
                y: () => `+=${gsap.utils.random(40, 120, 1)}`,
                x: () => `+=${gsap.utils.random(-60, 60, 1)}`,
                rotate: (i) => (SPOTS[i]?.[2] ?? 0) + gsap.utils.random(-40, 40, 1),
                duration: 0.3,
                ease: "power2.in",
                stagger: { each: 0.06, from: "random" },
              },
              2.7,
            )
            .to(n, { open: 1, duration: 0.06 * 11 + 0.3, ease: "none", onUpdate: showCount }, 2.7)
            .to(".chaos-ram", { autoAlpha: 0, scale: 0.8, duration: 0.2 }, 2.9)
            // 4) One tab left: papawiz lands with a pop and a burst of sparks.
            .fromTo(".chaos-one", { scale: 0.2, autoAlpha: 0, rotate: -8 }, { scale: 1, autoAlpha: 1, rotate: 0, duration: 0.45, ease: "back.out(2.4)" }, 3.6)
            .fromTo(
              ".chaos-spark",
              { x: 0, y: 0, scale: 0, autoAlpha: 1 },
              {
                x: (i) => Math.cos(BURST[i] ?? 0) * (desktop ? 340 : 170),
                y: (i) => Math.sin(BURST[i] ?? 0) * (desktop ? 120 : 90),
                scale: 1,
                autoAlpha: 0,
                duration: 0.5,
                ease: "power2.out",
              },
              3.7,
            )
            .fromTo(".chaos-caption-2", { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.3 }, 3.85)
            .to({}, { duration: 0.6 });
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
        <Sticker name="melting" size={110} rotate={-10} className="left-[4%] top-[12%] scale-75 md:left-[8%] md:top-[14%] md:scale-100" />
        <Sticker name="clock" size={84} rotate={14} className="bottom-[8%] right-[6%]" />

        {/* Browser-style status strip: how many tabs are open right now. */}
        <div className="absolute inset-x-0 top-[13%] z-30 flex flex-col items-center gap-3 md:top-[15%]">
          <p
            className="chaos-meter label flex items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-white/80 backdrop-blur data-[level=hot]:border-[var(--color-c3)] data-[level=hot]:text-[var(--color-c3)] data-[level=warm]:border-[var(--color-c1)]/60"
            data-level="ok"
          >
            <span aria-hidden="true" className="flex gap-1">
              <span className="h-2 w-2 rounded-full bg-[#ff5f57]" />
              <span className="h-2 w-2 rounded-full bg-[#febc2e]" />
              <span className="h-2 w-2 rounded-full bg-[#28c840]" />
            </span>
            tabs open: <span className="chaos-count tabular-nums">00</span>
          </p>
          <p className="chaos-caption-1 label text-[var(--color-c1)]">this you?</p>
        </div>

        <div className="chaos-pile absolute inset-0">
          <ul aria-label="A messy set of study tabs" className="absolute left-1/2 top-[54%] h-0 w-0">
            {TABS.map((tab) => (
              <li
                key={tab.t}
                className="chaos-tab invisible absolute left-0 top-0 flex w-max max-w-[78vw] items-center gap-2 rounded-xl border border-white/15 bg-[#161616] px-3 py-2 text-[13px] text-white/85 shadow-[0_12px_30px_rgba(0,0,0,0.6)] md:max-w-none md:px-4 md:py-3 md:text-base"
              >
                <span aria-hidden="true">{tab.i}</span>
                <span className="truncate">{tab.t}</span>
                <span aria-hidden="true" className="chaos-x ml-1 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs leading-none text-white/35">
                  ×
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p
          aria-hidden="true"
          className="chaos-ram invisible absolute bottom-[18%] left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[var(--color-c3)] px-3 py-2 font-semibold text-black shadow-[0_10px_30px_rgba(255,77,77,0.4)] md:bottom-[14%] md:text-lg"
        >
          ⚠️ your browser is using 4.2 gb of ram 💀
        </p>

        <div className="chaos-one invisible absolute left-1/2 top-1/2 z-30 flex w-[min(92vw,640px)] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-6">
          <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[30%]">
            {BURST.map((_, i) => (
              <span
                key={i}
                className="chaos-spark absolute -ml-1.5 -mt-1.5 block h-3 w-3 rotate-45 rounded-[2px]"
                style={{ background: i % 2 ? "var(--color-c1)" : "#fff" }}
              />
            ))}
          </div>
          <div className="relative flex items-center gap-3 rounded-2xl border-2 border-[var(--color-c1)] bg-[#111] px-5 py-4 text-lg font-semibold shadow-[0_0_60px_rgba(255,217,61,0.35)] md:px-6 md:text-2xl">
            <img src="/stickers/sparkles.png" alt="" width={34} height={34} className="shrink-0" />
            <span>papawiz: 1 tab. full paper. mark scheme included.</span>
          </div>
          <p className="chaos-caption-2 invisible label text-[var(--color-c1)]">12 → 1. now it&apos;s one tab ✓</p>
        </div>
      </div>
    </section>
  );
}
