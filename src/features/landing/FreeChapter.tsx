"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[2]!;

const BIG = [
  { k: "∞", v: "papers. no daily limit, no weekly limit, no limit limit." },
  { k: "0", v: "paywalls on past-paper questions. building papers stays free." },
  { k: "1", v: "catch: free PDFs carry a small papawiz watermark. that's it." },
];

const FREE = [
  "unlimited paper generation",
  "every past-paper question we have",
  "every subject + topic we cover",
  "difficulty + question type + marks",
  "preview, edit, reorder, reroll",
  "PDF download (watermarked)",
];
const PREMIUM = [
  "everything in free",
  "no watermark on your PDFs",
  "your school's name on every paper",
  "logo, cover page + saved templates",
  "AI questions: fresh ones, labelled AI-made",
  "AI worked solutions + photo checking",
  "200 AI credits a month (shared free AI)",
];

export function FreeChapter({ monthly = 299, yearly = 2499 }: { monthly?: number; yearly?: number }) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: root.current, start: "top 75%" } });
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".big-k", { yPercent: 60, autoAlpha: 0, rotate: -8, duration: 1, stagger: 0.15, ease: "back.out(1.8)", scrollTrigger: { trigger: ".big-row", start: "top 80%" } });
        gsap.from(".plan", { y: 80, autoAlpha: 0, rotate: (i) => (i ? 4 : -4), duration: 1, stagger: 0.12, ease: "expo.out", scrollTrigger: { trigger: ".plans", start: "top 80%" } });
      });
    },
    { scope: root },
  );

  return (
    <section id="free" ref={root} className="relative overflow-x-clip py-32 md:py-44">
      <ChapterHead chapter={chapter} title={<>free.<br />like, actually.</>} kicker="the past-paper builder is free forever. we make money from extras for teachers and schools, not from locking questions." />
      <Sticker name="money" size={110} rotate={-12} className="right-[5%] top-28 md:right-[14%]" />

      <div className="big-row relative z-10 mx-auto mt-16 grid max-w-6xl gap-4 px-4 md:grid-cols-3 md:px-6">
        {BIG.map((b) => (
          <div key={b.k} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-7">
            <p className="big-k font-[family-name:var(--font-display)] text-[110px] font-extrabold leading-[0.85] tracking-[-0.06em] text-[var(--color-c3)]">{b.k}</p>
            <p className="mt-4 text-lg leading-snug text-white/80">{b.v}</p>
          </div>
        ))}
      </div>

      <div className="plans relative z-10 mx-auto mt-6 grid max-w-6xl gap-4 px-4 md:grid-cols-2 md:px-6">
        <div className="plan rounded-3xl bg-white p-8 text-black">
          <div className="flex items-center justify-between">
            <h3 className="font-[family-name:var(--font-display)] text-4xl font-extrabold tracking-[-0.05em]">free</h3>
            <span className="label rounded-full bg-black px-3 py-1 text-white">forever</span>
          </div>
          <ul className="mt-6 space-y-3">
            {FREE.map((f) => (
              <li key={f} className="flex gap-3 text-lg"><span aria-hidden="true">✅</span>{f}</li>
            ))}
          </ul>
        </div>
        <div className="plan relative overflow-hidden rounded-3xl bg-[var(--color-c4)] p-8 text-black">
          <div className="flex items-center justify-between">
            <h3 className="font-[family-name:var(--font-display)] text-4xl font-extrabold tracking-[-0.05em]">premium</h3>
            <span className="label rounded-full bg-black px-3 py-1 text-white">৳{monthly}/mo</span>
          </div>
          <ul className="mt-6 space-y-3">
            {PREMIUM.map((f) => (
              <li key={f} className="flex gap-3 text-lg"><span aria-hidden="true">✨</span>{f}</li>
            ))}
          </ul>
          <a href="/pricing" className="relative z-10 mt-8 inline-flex rounded-full bg-black px-6 py-3 font-bold text-white transition-transform hover:-translate-y-0.5">
            get premium · ৳{yearly.toLocaleString("en-IN")}/yr ↗
          </a>
          <img src="/stickers/gem.png" alt="" aria-hidden="true" width={120} height={120} className="sticker absolute -bottom-4 -right-4 rotate-12" />
        </div>
      </div>
    </section>
  );
}
