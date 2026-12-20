"use client";

import { useMemo, useRef, useState } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { CHAPTERS } from "./chapters";
import { ChapterHead, CHAPTER_HEAD_FROM } from "./ChapterHead";
import { Sticker } from "./Sticker";
import { DEMO_TOPICS, pickDemoPaper, type DemoQ, type Vibe } from "./demoBank";

const chapter = CHAPTERS[1]!;
const VIBE_LABEL: Record<Vibe, string> = { chill: "chill 😌", balanced: "balanced ⚖️", sweaty: "sweaty 🥵" };
const DIFF_DOT: Record<DemoQ["diff"], string> = { easy: "bg-[var(--color-c2)]", medium: "bg-[var(--color-c1)]", hard: "bg-[var(--color-c3)]" };

export function BuildDemo() {
  const root = useRef<HTMLElement>(null);
  const totalRef = useRef<HTMLSpanElement>(null);
  const [subject, setSubject] = useState<DemoQ["subject"]>("maths");
  const [topics, setTopics] = useState<string[]>(DEMO_TOPICS.maths);
  const [marks, setMarks] = useState(30);
  const [vibe, setVibe] = useState<Vibe>("balanced");
  const [seed, setSeed] = useState(2026);

  const paper = useMemo(() => pickDemoPaper({ subject, topics, marks, vibe, seed }), [subject, topics, marks, vibe, seed]);

  const { contextSafe } = useGSAP(
    () => {
      gsap.from(".ch-tag, .ch-title, .ch-kicker", { ...CHAPTER_HEAD_FROM, scrollTrigger: { trigger: root.current, start: "top 75%" } });
      gsap.from(".build-panel", { y: 60, autoAlpha: 0, duration: 1, stagger: 0.15, ease: "expo.out", scrollTrigger: { trigger: ".build-grid", start: "top 80%" } });
    },
    { scope: root },
  );

  // Every time the paper changes: questions pop in, total counts up.
  useGSAP(
    () => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce) return;
      gsap.from(".paper-q", { y: 14, autoAlpha: 0, duration: 0.45, stagger: 0.05, ease: "power3.out" });
      const counter = { v: 0 };
      gsap.to(counter, {
        v: paper.total,
        duration: 0.8,
        ease: "power2.out",
        onUpdate: () => {
          if (totalRef.current) totalRef.current.textContent = String(Math.round(counter.v));
        },
      });
    },
    { scope: root, dependencies: [paper], revertOnUpdate: true },
  );

  const reroll = contextSafe(() => {
    gsap.fromTo(".dice", { rotate: 0 }, { rotate: 360, duration: 0.6, ease: "back.out(1.6)" });
    setSeed((s) => s + 1);
  });

  function switchSubject(s: DemoQ["subject"]) {
    setSubject(s);
    setTopics(DEMO_TOPICS[s]);
  }
  function toggleTopic(t: string) {
    setTopics((cur) => (cur.includes(t) ? (cur.length > 1 ? cur.filter((x) => x !== t) : cur) : [...cur, t]));
  }

  const short = marks - paper.total;

  return (
    <section id="build" ref={root} className="relative py-32 md:py-44">
      <ChapterHead
        chapter={chapter}
        title={<>3 taps.<br />1 paper.</>}
        kicker="pick a subject, topics, total marks and a difficulty vibe. papawiz pulls real questions, adds up the marks, and never goes over your total. try the demo 👇"
      />
      <Sticker name="pencil" size={96} rotate={20} className="right-[6%] top-24 md:right-[12%]" />

      <div className="build-grid relative z-10 mx-auto mt-14 grid max-w-6xl gap-6 px-4 md:mt-20 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:px-6">
        {/* controls */}
        <div className="build-panel flex flex-col gap-7 rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 md:p-8">
          <fieldset>
            <legend className="label mb-3 text-white/50">subject</legend>
            <div className="flex gap-2">
              {(["maths", "physics"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={subject === s}
                  onClick={() => switchSubject(s)}
                  className={`rounded-full px-5 py-2.5 font-semibold transition-colors ${subject === s ? "bg-[var(--color-c2)] text-black" : "bg-white/5 text-white/80 hover:bg-white/10"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="label mb-3 text-white/50">topics</legend>
            <div className="flex flex-wrap gap-2">
              {DEMO_TOPICS[subject].map((t) => {
                const on = topics.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleTopic(t)}
                    className={`rounded-full border px-4 py-2 text-sm transition-colors ${on ? "border-[var(--color-c2)] bg-[var(--color-c2)]/15 text-white" : "border-white/15 text-white/60 hover:border-white/40"}`}
                  >
                    {on ? "✓ " : "+ "}
                    {t}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor="marks" className="label mb-3 flex justify-between text-white/50">
              <span>total marks</span>
              <span className="text-white">{marks}</span>
            </label>
            <input
              id="marks"
              type="range"
              min={10}
              max={50}
              step={5}
              value={marks}
              onChange={(e) => setMarks(Number(e.target.value))}
              className="w-full accent-[var(--color-c2)]"
            />
          </div>

          <fieldset>
            <legend className="label mb-3 text-white/50">difficulty vibe</legend>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(VIBE_LABEL) as Vibe[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={vibe === v}
                  onClick={() => setVibe(v)}
                  className={`rounded-2xl px-2 py-3 text-sm font-semibold transition-colors ${vibe === v ? "bg-white text-black" : "bg-white/5 text-white/75 hover:bg-white/10"}`}
                >
                  {VIBE_LABEL[v]}
                </button>
              ))}
            </div>
          </fieldset>

          <button
            type="button"
            onClick={reroll}
            className="flex items-center justify-center gap-3 rounded-2xl bg-[var(--color-c2)] px-6 py-4 text-lg font-bold text-black transition-transform hover:-translate-y-0.5 active:translate-y-0"
          >
            <span className="dice inline-block" aria-hidden="true">🎲</span> reroll paper
          </button>
          <p className="label text-white/35">demo: {paper.questions.length} questions from a small sample bank · seed {seed}</p>
        </div>

        {/* the paper */}
        <div className="build-panel relative">
          <article
            aria-live="polite"
            className="relative overflow-hidden rounded-[22px] bg-[#fbfaf6] p-6 text-[#111] shadow-[0_30px_80px_rgba(0,0,0,0.6)] md:p-10"
          >
            {/* free plan watermark: the only catch */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="-rotate-[28deg] font-[family-name:var(--font-display)] text-[120px] font-extrabold tracking-[-0.06em] text-black/[0.045] md:text-[160px]">papawiz</span>
            </div>
            <header className="relative flex items-start justify-between gap-4 border-b-2 border-black pb-4">
              <div>
                <p className="label text-black/50">sample paper · {subject}</p>
                <h3 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-[-0.04em] md:text-3xl">
                  {topics.join(", ")}
                </h3>
              </div>
              <div className="shrink-0 text-right">
                <p className="label text-black/50">total</p>
                <p className="font-[family-name:var(--font-display)] text-3xl font-extrabold md:text-4xl">
                  <span ref={totalRef}>{paper.total}</span>
                  <span className="text-black/35">/{marks}</span>
                </p>
              </div>
            </header>
            <ol className="relative mt-5 space-y-4">
              {paper.questions.map((q, i) => (
                <li key={q.id} className="paper-q grid grid-cols-[auto_1fr_auto] items-baseline gap-3 border-b border-black/10 pb-3 last:border-0">
                  <span className="font-bold">{i + 1}</span>
                  <span className="leading-snug">
                    {q.text}
                    <span className="label ml-2 inline-flex items-center gap-1 align-middle text-[10px] text-black/45">
                      <span className={`inline-block h-2 w-2 rounded-full ${DIFF_DOT[q.diff]}`} />
                      {q.topic}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">[{q.marks}]</span>
                </li>
              ))}
            </ol>
            {short > 0 ? (
              <p className="relative mt-5 rounded-xl bg-black/5 px-4 py-3 text-sm">
                heads up: this demo bank only had {paper.total} marks that fit. the real engine tells you exactly what&apos;s missing so you can widen topics or years. it never invents questions or goes over your total.
              </p>
            ) : null}
          </article>
        </div>
      </div>
    </section>
  );
}
