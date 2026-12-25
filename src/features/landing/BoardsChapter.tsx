"use client";

import { useRef, useState } from "react";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[4]!;

const ROW_A = ["igcse", "gcse", "a level", "as level", "o level", "ib diploma"];
const ROW_B = ["class 10", "class 12", "international a level", "your syllabus", "any board"];
const STICK = ["books", "cap", "dna", "testtube", "ruler", "brain", "owl", "bulb"];

// "Pick yours": exam names only, to show what you'd be sitting. Nothing here is saved anywhere.
const PICKS = [
  { id: "igcse", s: "books" },
  { id: "gcse", s: "pencil" },
  { id: "a level", s: "brain" },
  { id: "as level", s: "bulb" },
  { id: "o level", s: "owl" },
  { id: "ib diploma", s: "globe" },
  { id: "class 10", s: "ruler" },
  { id: "class 12", s: "cap" },
  { id: "something else", s: "ghost" },
];

function joinPicks(list: string[]): string {
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} + ${list[list.length - 1]}`;
}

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
  const [picked, setPicked] = useState<string[]>([]);

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: root.current, start: "top 75%" } });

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

        // The chips drop in, then a light runs along them once to say "tap me".
        const tl = gsap.timeline({ scrollTrigger: { trigger: ".pick", start: "top 75%" } });
        tl.from(".pick-head > *", { y: 30, autoAlpha: 0, duration: 0.7, stagger: 0.08, ease: "expo.out" })
          .from(".chip", { y: 40, autoAlpha: 0, rotate: (i) => (i % 2 ? 6 : -6), duration: 0.6, stagger: 0.05, ease: "back.out(2)" }, 0.15)
          .fromTo(".chip-glow", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.18, stagger: 0.07, yoyo: true, repeat: 1, ease: "sine.inOut" }, "-=0.1");
      });
    },
    { scope: root },
  );

  const pop = contextSafe((btn: HTMLElement, on: boolean) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.fromTo(btn, { scale: on ? 0.85 : 1.05 }, { scale: 1, duration: 0.5, ease: "elastic.out(1, 0.4)" });
    if (on) {
      gsap.fromTo(
        btn.querySelector(".chip-sticker"),
        { y: 0, scale: 0.4, rotate: -30 },
        { y: -26, scale: 1.25, rotate: 12, duration: 0.25, ease: "power2.out", yoyo: true, repeat: 1 },
      );
    }
  });

  const toggle = (id: string, btn: HTMLElement) => {
    const on = !picked.includes(id);
    setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
    pop(btn, on);
  };

  return (
    <section id="boards" ref={root} className="relative overflow-hidden py-32 md:py-44">
      <ChapterHead
        chapter={chapter}
        title={<>any board.<br />your syllabus.</>}
        kicker="built for exam boards everywhere, not just one. questions get matched to your exact syllabus version, so you don't revise stuff that isn't even on your exam anymore. we're launching board by board."
      />
      <Sticker name="globe" size={96} rotate={-10} className="right-[6%] top-24 md:right-[18%] md:top-36" />

      <div className="relative z-10 mt-16 -rotate-2 border-y border-white/10 bg-black/60 py-4">
        <Row words={ROW_A} dir={1} />
        <Row words={ROW_B} dir={-1} outlined />
      </div>

      {/* Pick your exam: a toy. State lives in this tab only. */}
      <div className="pick relative z-10 mx-auto mt-20 max-w-6xl px-4 md:mt-28 md:px-6">
        <div className="pick-head flex flex-wrap items-end justify-between gap-4">
          <h3 className="mega text-[clamp(2.6rem,6vw,5rem)] text-white">what are you sitting?</h3>
          <p className="label text-white/50">tap all that apply. nothing gets saved.</p>
        </div>

        <div className="mt-8 flex flex-wrap gap-3" role="group" aria-label="pick the exams you are sitting">
          {PICKS.map((p) => {
            const on = picked.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                onClick={(e) => toggle(p.id, e.currentTarget)}
                className={`chip relative flex items-center gap-2 overflow-visible rounded-full border-2 py-2 pl-2 pr-5 text-lg font-semibold transition-colors md:text-xl ${
                  on ? "border-[var(--color-c5)] bg-[var(--color-c5)] text-black" : "border-white/20 bg-white/[0.03] text-white hover:border-[var(--color-c5)]"
                }`}
              >
                <span className="chip-glow pointer-events-none invisible absolute inset-0 rounded-full bg-[var(--color-c5)]/35" aria-hidden="true" />
                <img src={`/stickers/${p.s}.png`} alt="" aria-hidden="true" width={36} height={36} className="chip-sticker sticker relative h-9 w-9" style={{ touchAction: "auto" }} />
                <span className="relative">{p.id}</span>
                {on ? <span className="relative text-sm" aria-hidden="true">✓</span> : null}
              </button>
            );
          })}
        </div>

        <div className="mt-8 rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 md:p-8" aria-live="polite">
          {picked.length === 0 ? (
            <p className="text-lg text-white/60 md:text-xl">tap what you&apos;re sitting ↑ no account, no form, just vibes.</p>
          ) : (
            <>
              <p className="text-xl leading-snug text-white md:text-2xl">
                <span className="text-[var(--color-c5)]">{joinPicks(picked)}</span>
                {picked.length >= 3 ? ". stacked revision era, respect." : ". good pick."}
              </p>
              <p className="mt-3 max-w-2xl text-base leading-snug text-white/65 md:text-lg">
                we&apos;re launching board by board, so papers for each one drop when they&apos;re properly ready, not before.
                {picked.includes("something else") ? " not listed? the list grows one board at a time." : ""}
              </p>
            </>
          )}
        </div>
        <p className="label mt-4 text-white/35">exam names are just the exams you sit. papawiz isn&apos;t affiliated with or endorsed by any exam board.</p>
      </div>
    </section>
  );
}
