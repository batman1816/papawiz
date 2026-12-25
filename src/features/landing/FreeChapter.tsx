"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";
import { Sticker } from "./Sticker";

const chapter = CHAPTERS[2]!;

/**
 * The three stat moments. `from` is where the counter starts rolling; the server-rendered
 * text is always the final value, so no-JS and reduced-motion visitors see the truth straight away.
 */
const STATS = [
  { k: "∞", sr: "unlimited", from: 0, label: "papers", v: "no daily limit. no weekly limit. no limit limit. build as many as you want.", sticker: "hundred" },
  { k: "0", sr: "zero", from: 49, label: "paywalls", v: "on past-paper questions. picking, filtering and building papers stays free.", sticker: "lock" },
  { k: "1", sr: "one", from: 0, label: "catch", v: "free PDFs carry a small papawiz watermark. that's the whole catch, fr.", sticker: "memo" },
] as const;

type Cell = { ok: boolean; note?: string };
// Honest table: free is the plan from day one; premium is not out yet.
const ROWS: { f: string; free: Cell; pro: Cell }[] = [
  { f: "build papers from past-paper questions", free: { ok: true, note: "unlimited" }, pro: { ok: true, note: "unlimited" } },
  { f: "filter by board, topic, difficulty, marks", free: { ok: true }, pro: { ok: true } },
  { f: "preview, edit, reorder, reroll", free: { ok: true }, pro: { ok: true } },
  { f: "PDF download", free: { ok: true, note: "small watermark" }, pro: { ok: true, note: "no watermark" } },
  { f: "school logo, cover page, custom headers", free: { ok: false }, pro: { ok: true } },
  { f: "AI wizard: fresh similar questions", free: { ok: false, note: "premium only" }, pro: { ok: true, note: "labelled ai" } },
  { f: "AI answers + mark schemes", free: { ok: false }, pro: { ok: true } },
];

function Mark({ c, tone }: { c: Cell; tone: "free" | "pro" }) {
  return (
    <span className="flex flex-col items-center gap-1 text-center">
      <span
        className={`row-mark grid h-8 w-8 place-items-center rounded-full text-base font-bold ${
          c.ok ? (tone === "free" ? "bg-[var(--color-c3)] text-black" : "bg-[var(--color-c4)] text-black") : "border border-white/20 text-white/35"
        }`}
        aria-hidden="true"
      >
        {c.ok ? "✓" : "✕"}
      </span>
      <span className="sr-only">{c.ok ? "included" : "not included"}</span>
      {c.note ? <span className="label text-[9px] leading-tight text-white/55 md:text-[10px]">{c.note}</span> : null}
    </span>
  );
}

export function FreeChapter() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: root.current, start: "top 75%" } });

        gsap.utils.toArray<HTMLElement>(".stat").forEach((row) => {
          const num = row.querySelector<HTMLElement>(".stat-k");
          const final = row.dataset.k ?? "";
          const from = Number(row.dataset.from ?? 0);
          const tl = gsap.timeline({ scrollTrigger: { trigger: row, start: "top 78%" } });
          tl.from(row.querySelector(".stat-line"), { scaleX: 0, transformOrigin: "left center", duration: 0.9, ease: "expo.out" })
            .from(num, { yPercent: 40, autoAlpha: 0, rotate: -6, duration: 0.8, ease: "back.out(1.7)" }, 0.05)
            .from(row.querySelectorAll(".stat-label, .stat-v"), { y: 24, autoAlpha: 0, duration: 0.7, stagger: 0.08, ease: "expo.out" }, 0.25)
            .from(row.querySelector("[data-sticker]"), { scale: 0, rotate: -40, duration: 0.7, ease: "back.out(2.5)" }, 0.5);

          if (!num) return;
          // The counter: ∞ rolls up through big numbers until it gives up; 0 counts down; 1 ticks up.
          const counter = { v: from };
          const infinite = final === "∞";
          tl.to(
            counter,
            {
              v: infinite ? 9999 : Number(final),
              duration: infinite ? 1.3 : 1,
              ease: infinite ? "expo.in" : "power2.out",
              onUpdate: () => {
                num.textContent = String(Math.round(counter.v));
              },
              onComplete: () => {
                num.textContent = final;
              },
            },
            0.1,
          );
          if (infinite) tl.fromTo(num, { scale: 1.25 }, { scale: 1, duration: 0.7, ease: "elastic.out(1, 0.45)" });
          if (final === "1") {
            tl.fromTo(row.querySelector(".stamp"), { scale: 2.4, rotate: -30, autoAlpha: 0 }, { scale: 1, rotate: -12, autoAlpha: 1, duration: 0.4, ease: "power4.in" }, 0.9).fromTo(
              row.querySelector(".stamp-paper"),
              { x: 0 },
              { x: 4, duration: 0.06, yoyo: true, repeat: 3, ease: "sine.inOut" },
            );
          }
        });

        gsap.from(".cmp-head > *", { y: 50, autoAlpha: 0, duration: 0.8, stagger: 0.1, ease: "expo.out", scrollTrigger: { trigger: ".cmp", start: "top 80%" } });
        gsap.from(".cmp-row", { x: -30, autoAlpha: 0, duration: 0.6, stagger: 0.06, ease: "expo.out", scrollTrigger: { trigger: ".cmp-table", start: "top 75%" } });
        gsap.from(".cmp .row-mark", { scale: 0, duration: 0.4, stagger: 0.03, ease: "back.out(3)", delay: 0.2, scrollTrigger: { trigger: ".cmp-table", start: "top 75%" } });
      });
    },
    { scope: root },
  );

  return (
    <section id="free" ref={root} className="relative py-32 md:py-44">
      <ChapterHead
        chapter={chapter}
        title={<>free.<br />like, actually.</>}
        kicker="the past-paper builder is free forever. the plan is to make money from extras for teachers and schools, not from locking questions."
      />
      <Sticker name="money" size={110} rotate={-12} className="right-[5%] top-28 md:right-[14%]" />

      {/* Stat moments: one giant number per row, report style */}
      <div className="relative z-10 mx-auto mt-16 max-w-6xl px-4 md:mt-24 md:px-6">
        {STATS.map((s) => (
          <div
            key={s.label}
            className="stat relative grid items-end gap-x-10 gap-y-3 py-8 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:py-12"
            data-k={s.k}
            data-from={s.from}
          >
            <span className="stat-line absolute inset-x-0 top-0 h-px bg-white/15" aria-hidden="true" />
            <p
              className="stat-k font-[family-name:var(--font-display)] text-[clamp(8rem,24vw,19rem)] font-extrabold leading-[0.78] tracking-[-0.07em] text-[var(--color-c3)] tabular-nums"
              aria-hidden="true"
            >
              {s.k}
            </p>
            <div className="relative pb-2 md:pb-6">
              <p className="stat-label mega text-[clamp(2.6rem,6vw,5rem)] text-white">
                <span className="sr-only">{s.sr} </span>
                {s.label}
              </p>
              <p className="stat-v mt-3 max-w-md text-lg leading-snug text-white/75 md:text-xl">{s.v}</p>
              {s.k === "1" ? (
                <div className="stamp-paper relative mt-6 h-28 w-48 rotate-[-2deg] rounded-lg bg-white p-3 text-black shadow-[0_18px_40px_rgb(0_0_0/0.5)]" aria-hidden="true">
                  <span className="block h-1.5 w-3/4 rounded bg-black/15" />
                  <span className="mt-2 block h-1.5 w-1/2 rounded bg-black/15" />
                  <span className="mt-2 block h-1.5 w-2/3 rounded bg-black/15" />
                  <span className="mt-2 block h-1.5 w-2/5 rounded bg-black/15" />
                  <span className="stamp label absolute bottom-3 right-3 rotate-[-12deg] rounded border-2 border-[var(--color-c3)] px-2 py-0.5 text-[10px] text-[var(--color-c3)]">
                    made with papawiz
                  </span>
                </div>
              ) : null}
            </div>
            <Sticker name={s.sticker} size={84} rotate={s.k === "0" ? 10 : -8} className="right-0 top-6 md:right-4 md:top-10" />
          </div>
        ))}
      </div>

      {/* Free vs premium, the honest version */}
      <div className="cmp relative z-10 mx-auto mt-16 max-w-6xl px-4 md:mt-24 md:px-6">
        <div className="cmp-head flex flex-wrap items-end justify-between gap-4">
          <h3 className="mega text-[clamp(2.6rem,6vw,5rem)] text-white">free vs premium</h3>
          <p className="label max-w-xs text-white/55">no fake discounts. no trial that eats your card. premium isn&apos;t out yet.</p>
        </div>
        <div className="cmp-table mt-8 overflow-hidden rounded-3xl border border-white/10 bg-[#0d0d0d]">
          <div className="grid grid-cols-[minmax(0,1fr)_76px_76px] items-end gap-2 border-b border-white/10 px-4 py-5 sm:grid-cols-[minmax(0,1fr)_140px_140px] md:px-8">
            <span className="label text-white/45">what you get</span>
            <span className="flex flex-col items-center gap-2">
              <span className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-[-0.05em] text-[var(--color-c3)] md:text-3xl">free</span>
              <span className="label rounded-full bg-[var(--color-c3)] px-2 py-0.5 text-[9px] text-black">£0 forever</span>
            </span>
            <span className="flex flex-col items-center gap-2">
              <span className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-[-0.05em] text-[var(--color-c4)] md:text-3xl">premium</span>
              <span className="label rounded-full border border-[var(--color-c4)] px-2 py-0.5 text-[9px] text-[var(--color-c4)]">coming soon</span>
            </span>
          </div>
          <ul>
            {ROWS.map((r) => (
              <li
                key={r.f}
                className="cmp-row grid grid-cols-[minmax(0,1fr)_76px_76px] items-center gap-2 border-b border-white/[0.06] px-4 py-4 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_140px_140px] md:px-8"
              >
                <span className="text-base leading-snug text-white/85 md:text-lg">{r.f}</span>
                <Mark c={r.free} tone="free" />
                <Mark c={r.pro} tone="pro" />
              </li>
            ))}
          </ul>
        </div>
        <p className="label mt-4 text-white/40">premium price: not decided yet. we&apos;ll say it loud and clear before anyone pays a penny.</p>
      </div>
    </section>
  );
}
