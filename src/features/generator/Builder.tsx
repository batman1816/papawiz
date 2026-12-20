"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { buildPaperAction, type BuildResponse } from "./actions";
import { LIMITS, MIX_PRESETS, ORDERINGS, suggestedMinutes, type BuilderInput, type Mix } from "./request";
import type { Fix } from "./shortfall";

export type BuilderSyllabus = { id: string; code: string; subject: string; qualification: string; board: string; questions: number };
export type BuilderNode = { id: string; parent_id: string | null; code: string | null; title: string; questions: number; depth: number };
export type BuilderSource = { year: number; series: string | null; paper_number: string | null; questions: number };
export type BuilderType = { id: string; name: string; questions: number; marks: number };
export type BuilderPool = { questions: number; marks: number; used: number };

type MixMode = "chill" | "balanced" | "sweaty" | "any" | "custom";
type Step = 2 | 3 | 4;

const DIFF_COLORS = { easy: "var(--color-c2)", medium: "var(--color-c1)", hard: "var(--color-c3)" } as const;
const inputCls =
  "h-12 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15 aria-invalid:border-[var(--color-c3)]";

function mixOf(mode: MixMode, custom: Mix): Mix | "any" {
  if (mode === "any") return "any";
  if (mode === "custom") return custom;
  return MIX_PRESETS.find((p) => p.id === mode)!.mix;
}

export function Builder({ syllabus, tree, sources, types, pool }: { syllabus: BuilderSyllabus; tree: BuilderNode[]; sources: BuilderSource[]; types: BuilderType[]; pool: BuilderPool }) {
  const topicsUsable = tree.some((n) => n.parent_id === null && n.questions > 0);
  const [step, setStep] = useState<Step>(topicsUsable ? 2 : 3);
  const [include, setInclude] = useState<string[]>([]);
  const [exclude, setExclude] = useState<string[]>([]);
  const [title, setTitle] = useState(`${syllabus.code} ${syllabus.subject.toLowerCase()} practice`);
  const defaultMarks = Math.max(1, Math.min(40, pool.marks || 40));
  const [marks, setMarks] = useState<number | "">(defaultMarks);
  const [duration, setDuration] = useState<number | "">(suggestedMinutes(defaultMarks));
  const [durationTouched, setDurationTouched] = useState(false);
  const [mixMode, setMixMode] = useState<MixMode>("balanced");
  const [custom, setCustom] = useState<Mix>({ easy: 30, medium: 40, hard: 30 });
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [papers, setPapers] = useState<string[]>([]);
  const [avoidUsed, setAvoidUsed] = useState(false);
  const [ordering, setOrdering] = useState<BuilderInput["ordering"]>("progressive");
  const [seed, setSeed] = useState("");
  const [allowOverBy, setAllowOverBy] = useState(0);
  const [result, setResult] = useState<BuildResponse | null>(null);
  const [pending, startTransition] = useTransition();
  const resultRef = useRef<HTMLDivElement>(null);

  const yearList = useMemo(() => {
    const m = new Map<number, number>();
    for (const s of sources) m.set(s.year, (m.get(s.year) ?? 0) + s.questions);
    return [...m.entries()].sort((a, b) => b[0] - a[0]);
  }, [sources]);
  const paperList = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of sources) if (s.paper_number) m.set(s.paper_number, (m.get(s.paper_number) ?? 0) + s.questions);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [sources]);

  const mix = mixOf(mixMode, custom);
  const customSum = custom.easy + custom.medium + custom.hard;
  const errors: Record<string, string> = {};
  if (!title.trim()) errors.title = "give your paper a name.";
  if (marks === "" || marks < LIMITS.minMarks || marks > LIMITS.maxMarks) errors.marks = `pick between ${LIMITS.minMarks} and ${LIMITS.maxMarks} marks.`;
  if (duration === "" || duration < LIMITS.minMinutes || duration > LIMITS.maxMinutes) errors.duration = `pick between ${LIMITS.minMinutes} and ${LIMITS.maxMinutes} minutes.`;
  if (mixMode === "custom" && customSum !== 100) errors.mix = `easy + medium + hard is ${customSum}%. make it 100%.`;
  if (seed && !/^\d{1,10}$/.test(seed)) errors.seed = "the seed is a whole number (or leave it empty).";
  const setupOk = Object.keys(errors).length === 0;

  function setMarksValue(v: number | "") {
    setMarks(v);
    setResult(null);
    setAllowOverBy(0);
    if (!durationTouched && v !== "" && v > 0) setDuration(suggestedMinutes(v));
  }

  function payload(over: Partial<BuilderInput>): BuilderInput {
    return {
      syllabusId: syllabus.id,
      title: title.trim(),
      durationMinutes: Number(duration),
      targetMarks: Number(marks),
      allowOverBy,
      mix,
      types: typeIds,
      include,
      exclude,
      years,
      papers,
      avoidUsed,
      ordering,
      seed: seed ? Math.min(Number(seed), LIMITS.maxSeed) : null,
      accept: false,
      ...over,
    };
  }

  function build(over: Partial<BuilderInput> = {}) {
    if (!setupOk) return setStep(3);
    startTransition(async () => {
      const res = await buildPaperAction(payload(over));
      setResult(res);
      requestAnimationFrame(() => resultRef.current?.focus());
    });
  }

  function applyFix(fix: Fix) {
    const over: Partial<BuilderInput> = {};
    if (fix.kind === "lowerTotal") {
      setMarks(fix.marks);
      over.targetMarks = fix.marks;
      if (!durationTouched) {
        setDuration(suggestedMinutes(fix.marks));
        over.durationMinutes = suggestedMinutes(fix.marks);
      }
    } else if (fix.kind === "allowOver") {
      setAllowOverBy(fix.extra);
      over.allowOverBy = fix.extra;
    } else if (fix.kind === "anyDifficulty") {
      setMixMode("any");
      over.mix = "any";
    } else if (fix.kind === "allTopics") {
      setInclude([]);
      setExclude([]);
      over.include = [];
      over.exclude = [];
    } else if (fix.kind === "anyType") {
      setTypeIds([]);
      over.types = [];
    } else if (fix.kind === "allSources") {
      setYears([]);
      setPapers([]);
      over.years = [];
      over.papers = [];
    } else if (fix.kind === "includeUsed") {
      setAvoidUsed(false);
      over.avoidUsed = false;
    }
    build(over);
  }

  const steps: Array<{ n: Step | 1; label: string; color: string }> = [
    { n: 1, label: syllabus.code, color: "var(--color-c1)" },
    { n: 2, label: topicsUsable ? "topics" : "topics (all)", color: "var(--color-c2)" },
    { n: 3, label: "set it up", color: "var(--color-c4)" },
    { n: 4, label: "build", color: "var(--color-c6)" },
  ];

  return (
    <div>
      <nav aria-label="builder steps" className="-mx-4 overflow-x-auto px-4 pb-2">
        <ol className="flex min-w-max gap-2">
          {steps.map((s) => {
            const current = s.n === step;
            const done = s.n === 1 || (typeof s.n === "number" && s.n < step);
            const cls = cn(
              "flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
              current ? "border-transparent text-black" : "border-white/15 text-white/75 hover:border-white/40",
            );
            const content = (
              <>
                <span className="font-display text-lg font-extrabold leading-none" style={{ color: current ? "#000" : s.color }}>
                  {done && !current ? "✓" : s.n}
                </span>
                <span>{s.label}</span>
              </>
            );
            return (
              <li key={s.n}>
                {s.n === 1 ? (
                  <Link href="/generate" className={cls} aria-label={`change syllabus (now ${syllabus.code})`}>
                    {content}
                  </Link>
                ) : (
                  <button type="button" className={cls} style={current ? { background: s.color } : undefined} aria-current={current ? "step" : undefined} onClick={() => setStep(s.n as Step)}>
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="min-w-0">
          {step === 2 ? (
            <Panel
              title="which topics?"
              kicker={topicsUsable ? "everything's in by default. tap ✓ to only use some topics, or ✕ to skip one." : "topics for this syllabus aren't sorted yet, so we'll pull from everything. no stress."}
              footer={<NextButton onClick={() => setStep(3)}>next: set it up →</NextButton>}
            >
              {topicsUsable ? (
                <TopicPicker nodes={tree} include={include} exclude={exclude} setInclude={setInclude} setExclude={setExclude} />
              ) : (
                <p className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/65">all {pool.questions.toLocaleString("en-IN")} questions are in play.</p>
              )}
            </Panel>
          ) : null}

          {step === 3 ? (
            <Panel
              title="set it up"
              kicker={topicsUsable ? "name it, pick the marks and the vibe. that's it." : "topics aren't sorted for this syllabus yet, so we use them all. name it, pick the marks and the vibe."}
              footer={<NextButton onClick={() => setupOk && setStep(4)} disabled={!setupOk}>next: build →</NextButton>}
            >
              <div className="grid gap-7">
                <FieldBox label="paper name" htmlFor="title" error={errors.title}>
                  <input id="title" value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} className={inputCls} aria-invalid={Boolean(errors.title)} />
                </FieldBox>
                <div className="grid gap-5 sm:grid-cols-2">
                  <FieldBox label="total marks" htmlFor="marks" error={errors.marks} hint={`never goes over this. ${pool.marks.toLocaleString("en-IN")} marks in the bank.`}>
                    <input id="marks" type="number" inputMode="numeric" min={LIMITS.minMarks} max={LIMITS.maxMarks} value={marks} onChange={(e) => setMarksValue(e.target.value === "" ? "" : Math.round(Number(e.target.value)))} className={inputCls} aria-invalid={Boolean(errors.marks)} />
                    <input type="range" aria-label="total marks slider" min={5} max={Math.max(10, Math.min(150, pool.marks))} value={typeof marks === "number" ? marks : 0} onChange={(e) => setMarksValue(Number(e.target.value))} className="mt-3 w-full accent-[var(--color-c6)]" />
                  </FieldBox>
                  <FieldBox
                    label="time (minutes)"
                    htmlFor="duration"
                    error={errors.duration}
                    hint={
                      durationTouched ? (
                        <button type="button" className="underline underline-offset-2 hover:text-white" onClick={() => { setDurationTouched(false); if (typeof marks === "number") setDuration(suggestedMinutes(marks)); }}>
                          use the suggested time
                        </button>
                      ) : (
                        "auto: about 1.2 minutes a mark."
                      )
                    }
                  >
                    <input id="duration" type="number" inputMode="numeric" min={LIMITS.minMinutes} max={LIMITS.maxMinutes} value={duration} onChange={(e) => { setDurationTouched(true); setDuration(e.target.value === "" ? "" : Math.round(Number(e.target.value))); }} className={inputCls} aria-invalid={Boolean(errors.duration)} />
                  </FieldBox>
                </div>

                <fieldset>
                  <legend className="label mb-3 text-white/55">difficulty vibe</legend>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {[
                      ...MIX_PRESETS.map((p) => ({ id: p.id as MixMode, label: `${p.label} ${p.emoji}`, sub: `${p.mix.easy}/${p.mix.medium}/${p.mix.hard}` })),
                      { id: "any" as MixMode, label: "any 🤷", sub: "no split" },
                      { id: "custom" as MixMode, label: "custom 🎛️", sub: "your call" },
                    ].map((p) => (
                      <button key={p.id} type="button" aria-pressed={mixMode === p.id} onClick={() => { setMixMode(p.id); setResult(null); }} className={cn("rounded-2xl px-2 py-3 text-sm font-semibold transition-colors", mixMode === p.id ? "bg-white text-black" : "bg-white/5 text-white/80 hover:bg-white/10")}>
                        {p.label}
                        <span className={cn("label mt-1 block text-[10px]", mixMode === p.id ? "text-black/55" : "text-white/40")}>{p.sub}</span>
                      </button>
                    ))}
                  </div>
                  {mixMode === "custom" ? (
                    <div className="mt-4 grid grid-cols-3 gap-3">
                      {(["easy", "medium", "hard"] as const).map((d) => (
                        <div key={d}>
                          <label htmlFor={`mix-${d}`} className="label mb-1.5 flex items-center gap-1.5 text-white/60">
                            <span className="size-2 rounded-full" style={{ background: DIFF_COLORS[d] }} aria-hidden="true" />
                            {d} %
                          </label>
                          <input id={`mix-${d}`} type="number" inputMode="numeric" min={0} max={100} value={custom[d]} onChange={(e) => setCustom((c) => ({ ...c, [d]: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) }))} className={inputCls} />
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {errors.mix ? <p className="mt-2 text-[13px] text-[var(--color-c3)]">{errors.mix}</p> : null}
                </fieldset>

                {types.length > 1 ? (
                  <ChipGroup legend="question types" hint="none = any type" items={types.map((t) => ({ key: t.id, label: t.name.toLowerCase(), count: t.questions }))} selected={typeIds} onChange={(v) => { setTypeIds(v); setResult(null); }} color="var(--color-c5)" />
                ) : null}
                {yearList.length > 1 ? (
                  <ChipGroup legend="years" hint="none = every year" items={yearList.map(([y, n]) => ({ key: String(y), label: String(y), count: n }))} selected={years.map(String)} onChange={(v) => { setYears(v.map(Number)); setResult(null); }} color="var(--color-c1)" />
                ) : null}
                {paperList.length > 1 ? (
                  <ChipGroup legend="papers" hint="none = every paper" items={paperList.map(([p, n]) => ({ key: p, label: /^\d+$/.test(p) ? `paper ${p}` : p, count: n }))} selected={papers} onChange={(v) => { setPapers(v); setResult(null); }} color="var(--color-c4)" />
                ) : null}

                <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-white/[0.04] p-4">
                  <input type="checkbox" checked={avoidUsed} onChange={(e) => setAvoidUsed(e.target.checked)} className="mt-1 size-4 accent-[var(--color-c6)]" />
                  <span>
                    <span className="block font-semibold">avoid questions i&apos;ve used</span>
                    <span className="block text-sm text-white/55">{pool.used > 0 ? `skips the ${pool.used} you've already downloaded.` : "you haven't downloaded any of these yet, so nothing to skip."}</span>
                  </span>
                </label>

                <details className="group rounded-2xl border border-white/10 px-4 py-3">
                  <summary className="label flex items-center justify-between text-white/60">
                    nerd settings <span aria-hidden="true" className="transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <FieldBox label="question order" htmlFor="ordering">
                      <select id="ordering" value={ordering} onChange={(e) => setOrdering(e.target.value as BuilderInput["ordering"])} className={cn(inputCls, "[&>option]:bg-[#141416]")}>
                        {ORDERINGS.map((o) => (
                          <option key={o.id} value={o.id}>{o.label}</option>
                        ))}
                      </select>
                    </FieldBox>
                    <FieldBox label="seed (optional)" htmlFor="seed" error={errors.seed} hint="same seed + same settings = same paper.">
                      <input id="seed" inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value.trim())} placeholder="random" className={inputCls} />
                    </FieldBox>
                  </div>
                </details>
              </div>
            </Panel>
          ) : null}

          {step === 4 ? (
            <Panel title="build it" kicker="real past-paper questions, marks added up for you. never over your total, never padded with filler.">
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <Fact k="marks" v={`${marks}${allowOverBy ? ` (+${allowOverBy})` : ""}`} />
                <Fact k="time" v={`${duration} min`} />
                <Fact k="vibe" v={mix === "any" ? "any" : `${mix.easy}/${mix.medium}/${mix.hard}`} />
                <Fact k="topics" v={include.length ? `${include.length} picked` : exclude.length ? `all but ${exclude.length}` : "all"} />
                <Fact k="years" v={years.length ? [...years].sort((a, b) => a - b).join(", ") : "all"} />
                <Fact k="types" v={typeIds.length ? `${typeIds.length} picked` : "any"} />
              </dl>
              <button type="button" onClick={() => build()} disabled={pending} className="mt-6 flex w-full items-center justify-center gap-3 rounded-full bg-[var(--color-c6)] px-6 py-4 text-lg font-bold text-black transition-transform hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-60">
                {pending ? (<><Spinner className="size-5" /> building…</>) : "build my paper ✨"}
              </button>
              <div ref={resultRef} tabIndex={-1} aria-live="polite" className="outline-none">
                {result ? <ResultBox result={result} pending={pending} onFix={applyFix} onKeep={(s) => build({ accept: true, seed: s })} onAdjust={() => setStep(3)} /> : null}
              </div>
            </Panel>
          ) : null}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <PaperCard syllabus={syllabus} title={title} marks={marks} duration={duration} mix={mix} topics={topicSummary(tree, include, exclude, topicsUsable)} pool={pool} />
        </aside>
      </div>
    </div>
  );
}

function Panel({ title, kicker, children, footer }: { title: string; kicker?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:p-8">
      <h2 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em] md:text-4xl">{title}</h2>
      {kicker ? <p className="mt-2 text-[15px] leading-relaxed text-white/60">{kicker}</p> : null}
      <div className="mt-6">{children}</div>
      {footer ? <div className="mt-8 flex justify-end border-t border-white/10 pt-5">{footer}</div> : null}
    </section>
  );
}

function NextButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="rounded-full bg-white px-6 py-3 font-semibold text-black transition-transform hover:-translate-y-0.5 disabled:opacity-40">
      {children}
    </button>
  );
}

function FieldBox({ label, htmlFor, error, hint, children }: { label: string; htmlFor: string; error?: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="label mb-2 block text-white/55">{label}</label>
      {children}
      {error ? <p className="mt-1.5 text-[13px] text-[var(--color-c3)]">{error}</p> : hint ? <p className="mt-1.5 text-[13px] text-white/45">{hint}</p> : null}
    </div>
  );
}

function ChipGroup({ legend, hint, items, selected, onChange, color }: { legend: string; hint: string; items: Array<{ key: string; label: string; count: number }>; selected: string[]; onChange: (v: string[]) => void; color: string }) {
  return (
    <fieldset>
      <legend className="label mb-3 flex w-full justify-between gap-3 text-white/55">
        <span>{legend}</span>
        <span className="normal-case tracking-normal text-white/35">{hint}</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {items.map((it) => {
          const on = selected.includes(it.key);
          return (
            <button key={it.key} type="button" aria-pressed={on} onClick={() => onChange(on ? selected.filter((k) => k !== it.key) : [...selected, it.key])} className={cn("rounded-full border px-3.5 py-2 text-sm transition-colors", on ? "text-white" : "border-white/15 text-white/65 hover:border-white/40")} style={on ? { borderColor: color, background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined}>
              {on ? "✓ " : ""}{it.label} <span className="text-white/40">· {it.count}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] px-4 py-3">
      <dt className="label text-white/45">{k}</dt>
      <dd className="mt-1 truncate font-semibold">{v}</dd>
    </div>
  );
}

function ResultBox({ result, pending, onFix, onKeep, onAdjust }: { result: BuildResponse; pending: boolean; onFix: (f: Fix) => void; onKeep: (seed: number) => void; onAdjust: () => void }) {
  if (result.status !== "short") {
    return <div role="alert" className="mt-6 rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">{result.message}</div>;
  }
  const empty = result.questionCount === 0;
  return (
    <div className="mt-6 rounded-3xl border border-[var(--color-c1)]/40 bg-[var(--color-c1)]/[0.06] p-5">
      <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">{empty ? "the bank can't make this one yet 😅" : `close: ${result.totalMarks} of ${result.targetMarks} marks`}</p>
      <ul className="mt-3 space-y-2 text-[15px] leading-relaxed text-white/80">
        {result.problems.map((p) => (
          <li key={p.text} className="flex gap-2"><span aria-hidden="true" className="text-[var(--color-c1)]">→</span><span>{p.text}</span></li>
        ))}
      </ul>
      {result.fixes.length > 0 ? (
        <>
          <p className="label mt-5 text-white/50">one-tap fixes (we rebuild right away)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {result.fixes.map((f) => (
              <button key={f.kind} type="button" disabled={pending} onClick={() => onFix(f)} className="rounded-full bg-[var(--color-c1)] px-4 py-2 text-sm font-semibold text-black transition-transform hover:-translate-y-0.5 disabled:opacity-50">{f.label}</button>
            ))}
          </div>
        </>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4">
        {result.canKeep ? (
          <button type="button" disabled={pending} onClick={() => onKeep(result.seed)} className="rounded-full border border-white/20 px-4 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50">
            keep it anyway ({result.totalMarks} marks, {result.questionCount} {result.questionCount === 1 ? "question" : "questions"})
          </button>
        ) : null}
        <button type="button" onClick={onAdjust} className="rounded-full px-4 py-2 text-sm font-semibold text-white/70 hover:bg-white/5 hover:text-white">adjust settings</button>
      </div>
    </div>
  );
}

function topicSummary(tree: BuilderNode[], include: string[], exclude: string[], usable: boolean): string {
  if (!usable || (include.length === 0 && exclude.length === 0)) return "everything";
  const name = (id: string) => tree.find((n) => n.id === id)?.title.toLowerCase() ?? "?";
  const list = (ids: string[]) => (ids.length <= 2 ? ids.map(name).join(", ") : `${ids.length} topics`);
  return `${include.length ? list(include) : "everything"}${exclude.length ? ` minus ${list(exclude)}` : ""}`;
}

function PaperCard({ syllabus, title, marks, duration, mix, topics, pool }: { syllabus: BuilderSyllabus; title: string; marks: number | ""; duration: number | ""; mix: Mix | "any"; topics: string; pool: BuilderPool }) {
  return (
    <div className="relative overflow-hidden rounded-[22px] bg-[#fbfaf6] p-6 text-[#111] shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="-rotate-[28deg] font-display text-[96px] font-extrabold tracking-[-0.06em] text-black/[0.045]">papawiz</span>
      </div>
      <p className="label relative text-black/50">your paper · {syllabus.code} {syllabus.subject.toLowerCase()}</p>
      <p className="relative mt-2 break-words font-display text-2xl font-extrabold leading-tight tracking-[-0.04em]">{title || "untitled paper"}</p>
      <div className="relative mt-5 grid grid-cols-2 gap-3 border-y-2 border-black py-4">
        <div>
          <p className="label text-black/50">total</p>
          <p className="font-display text-4xl font-extrabold tabular-nums">{marks || "–"}</p>
        </div>
        <div>
          <p className="label text-black/50">time</p>
          <p className="font-display text-4xl font-extrabold tabular-nums">{duration || "–"}<span className="text-lg text-black/40"> min</span></p>
        </div>
      </div>
      <div className="relative mt-4">
        <p className="label text-black/50">vibe</p>
        {mix === "any" ? (
          <p className="mt-1 text-sm font-semibold">any difficulty</p>
        ) : (
          <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-black/10" role="img" aria-label={`easy ${mix.easy}%, medium ${mix.medium}%, hard ${mix.hard}%`}>
            {(["easy", "medium", "hard"] as const).map((d) => <span key={d} style={{ width: `${mix[d]}%`, background: DIFF_COLORS[d] }} />)}
          </div>
        )}
      </div>
      <div className="relative mt-4">
        <p className="label text-black/50">topics</p>
        <p className="mt-1 text-sm font-semibold">{topics}</p>
      </div>
      <p className="label relative mt-5 text-black/40">bank: {pool.questions.toLocaleString("en-IN")} questions · {pool.marks.toLocaleString("en-IN")} marks</p>
    </div>
  );
}

function TopicPicker({ nodes, include, exclude, setInclude, setExclude }: { nodes: BuilderNode[]; include: string[]; exclude: string[]; setInclude: (v: string[]) => void; setExclude: (v: string[]) => void }) {
  const children = useMemo(() => {
    const m = new Map<string | null, BuilderNode[]>();
    for (const n of nodes) m.set(n.parent_id, [...(m.get(n.parent_id) ?? []), n]);
    return m;
  }, [nodes]);
  const parent = useMemo(() => new Map(nodes.map((n) => [n.id, n.parent_id])), [nodes]);
  const [open, setOpen] = useState<string[]>([]);

  const ancestors = (id: string) => {
    const out: string[] = [];
    let p = parent.get(id) ?? null;
    for (let i = 0; p && i < 10; i++) {
      out.push(p);
      p = parent.get(p) ?? null;
    }
    return out;
  };
  const descendants = (id: string) => {
    const out: string[] = [];
    const walk = (x: string) => (children.get(x) ?? []).forEach((c) => { out.push(c.id); walk(c.id); });
    walk(id);
    return new Set(out);
  };
  const toggleIn = (id: string) => {
    if (include.includes(id)) return setInclude(include.filter((x) => x !== id));
    const desc = descendants(id);
    setInclude([...include.filter((x) => !desc.has(x)), id]);
    setExclude(exclude.filter((x) => x !== id));
  };
  const toggleOut = (id: string) => {
    if (exclude.includes(id)) return setExclude(exclude.filter((x) => x !== id));
    const desc = descendants(id);
    setExclude([...exclude.filter((x) => !desc.has(x)), id]);
    setInclude(include.filter((x) => x !== id && !desc.has(x)));
  };

  const status = include.length === 0 && exclude.length === 0 ? "everything's in" : `${include.length ? `only ${include.length} picked` : "everything"}${exclude.length ? ` · skipping ${exclude.length}` : ""}`;

  const render = (n: BuilderNode, level: number): React.ReactNode => {
    const kids = children.get(n.id) ?? [];
    const anc = ancestors(n.id);
    const inheritedOut = anc.some((a) => exclude.includes(a));
    const inheritedIn = anc.some((a) => include.includes(a));
    const isIn = include.includes(n.id);
    const ownOut = exclude.includes(n.id);
    const expanded = open.includes(n.id);
    return (
      <li key={n.id}>
        <div className={cn("flex items-center gap-2 rounded-2xl border px-2.5 py-2 transition-colors", isIn ? "border-[var(--color-c2)] bg-[var(--color-c2)]/10" : ownOut ? "border-[var(--color-c3)]/60 bg-[var(--color-c3)]/[0.07]" : "border-white/10", inheritedOut && "opacity-45")} style={{ marginLeft: level * 14 }}>
          {kids.length > 0 ? (
            <button type="button" aria-expanded={expanded} aria-label={`${expanded ? "hide" : "show"} topics in ${n.title}`} onClick={() => setOpen(expanded ? open.filter((x) => x !== n.id) : [...open, n.id])} className="grid size-7 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10">
              <span aria-hidden="true" className={cn("transition-transform", expanded && "rotate-90")}>›</span>
            </button>
          ) : (
            <span className="size-7 shrink-0" aria-hidden="true" />
          )}
          <span className={cn("min-w-0 flex-1 text-[15px] leading-snug", (ownOut || inheritedOut) && "line-through decoration-[var(--color-c3)]")}>
            {n.code ? <span className="mr-1.5 font-mono text-xs text-white/40">{n.code}</span> : null}
            {n.title.toLowerCase()}
            {inheritedIn && !isIn && !ownOut ? <span className="label ml-2 text-[var(--color-c2)]">in</span> : null}
          </span>
          <span className={cn("label shrink-0", n.questions > 0 ? "text-white/45" : "text-white/25")} aria-label={`${n.questions} questions`}>{n.questions}</span>
          <button type="button" aria-pressed={isIn} aria-label={`only use ${n.title}`} disabled={inheritedOut} onClick={() => toggleIn(n.id)} className={cn("grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold transition-colors disabled:opacity-30", isIn ? "bg-[var(--color-c2)] text-black" : "bg-white/5 text-white/60 hover:bg-white/15")}>✓</button>
          <button type="button" aria-pressed={ownOut} aria-label={`skip ${n.title}`} disabled={inheritedOut} onClick={() => toggleOut(n.id)} className={cn("grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold transition-colors disabled:opacity-30", ownOut ? "bg-[var(--color-c3)] text-black" : "bg-white/5 text-white/60 hover:bg-white/15")}>✕</button>
        </div>
        {kids.length > 0 && expanded ? <ul className="mt-2 space-y-2">{kids.map((k) => render(k, level + 1))}</ul> : null}
      </li>
    );
  };

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="label text-white/60" aria-live="polite">{status}</p>
        {include.length || exclude.length ? (
          <button type="button" onClick={() => { setInclude([]); setExclude([]); }} className="label rounded-full border border-white/15 px-3 py-1.5 text-white/70 hover:border-white/40">reset</button>
        ) : null}
      </div>
      <ul className="space-y-2">{(children.get(null) ?? []).map((r) => render(r, 0))}</ul>
    </div>
  );
}
