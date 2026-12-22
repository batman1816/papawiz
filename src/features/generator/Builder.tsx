"use client";

import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { buildPaperAction, buildPickedPaperAction, loadPickListAction, type BuildResponse, type PickListResponse } from "./actions";
import { estimate, filterLite, filtersFrom, type LitePool } from "./estimate";
import { PickPanel, type PickFilterValues } from "./PickPanel";
import { comparePick, sourceLabel, toPickRows, totalMarks } from "./pick";
import { KINDS, LIMITS, METHODS, MIX_PRESETS, ORDERINGS, SESSION_LABELS, SPREADS, suggestedMinutes, type BuilderInput, type Mix } from "./request";
import type { Fix } from "./shortfall";
import { TopicTree } from "./TopicTree";
import { buildTreeIndex, countByNode, describeSelection, selectionToFilter, type TopicMode } from "./tree";
import { ChipGroup, Choice, DIFF_COLORS, EstimateStrip, Fact, FieldBox, NextButton, Panel, inputCls } from "./ui";

export type BuilderSyllabus = { id: string; code: string; subject: string; qualification: string; board: string; questions: number };
export type BuilderNode = { id: string; parent_id: string | null; code: string | null; title: string; questions: number; depth: number };
export type BuilderSource = { year: number; sessionId: string; series: string | null; paper_number: string | null; variant: string | null; questions: number };
export type BuilderType = { id: string; name: string; questions: number; marks: number };
export type BuilderPool = { questions: number; marks: number; used: number };

type MixMode = "chill" | "balanced" | "sweaty" | "any" | "custom";
type Step = 2 | 3 | 4;
type Entry = "random" | "pick" | "yearwise";

const ENTRIES: ReadonlyArray<{ id: Entry; label: string; emoji: string; sub: string }> = [
  { id: "random", label: "random build", emoji: "🎲", sub: "we roll the questions" },
  { id: "pick", label: "pick questions", emoji: "👆", sub: "tick them yourself" },
  { id: "yearwise", label: "yearwise", emoji: "📅", sub: "open a past paper" },
];

function mixOf(mode: MixMode, custom: Mix): Mix | "any" {
  if (mode === "any") return "any";
  if (mode === "custom") return custom;
  return MIX_PRESETS.find((p) => p.id === mode)!.mix;
}

const NO_PICKS: PickFilterValues = { include: [], exclude: [], typeIds: [], years: [], sessions: [], papers: [], avoidUsed: false };

export function Builder({
  syllabus,
  tree,
  sources,
  types,
  pool,
  lite,
  initialKind = "exam",
  open = null,
}: {
  syllabus: BuilderSyllabus;
  tree: BuilderNode[];
  sources: BuilderSource[];
  types: BuilderType[];
  pool: BuilderPool;
  lite: LitePool;
  initialKind?: "exam" | "worksheet";
  /** A past paper to open straight away, with all its questions ticked. */
  open?: BuilderSource | null;
}) {
  const index = useMemo(() => buildTreeIndex(tree), [tree]);
  const topicsUsable = tree.some((n) => n.parent_id === null && n.questions > 0);

  const [entry, setEntry] = useState<Entry>(open ? "yearwise" : "random");
  const [kind, setKind] = useState<"exam" | "worksheet">(initialKind);
  const [step, setStep] = useState<Step>(topicsUsable ? 2 : 3);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [topicMode, setTopicMode] = useState<TopicMode>("include");
  const [title, setTitle] = useState(open ? `${syllabus.code} ${syllabus.subject.toLowerCase()} ${sourceLabel({ year: open.year, session: open.series, paper: open.paper_number, variant: open.variant })}`.slice(0, 120) : `${syllabus.code} ${syllabus.subject.toLowerCase()} practice`);
  const defaultMarks = Math.max(1, Math.min(40, pool.marks || 40));
  const [method, setMethod] = useState<BuilderInput["method"] & string>("marks");
  const [marks, setMarks] = useState<number | "">(defaultMarks);
  const [count, setCount] = useState<number | "">(Math.max(1, Math.min(10, pool.questions || 10)));
  const [spread, setSpread] = useState<NonNullable<BuilderInput["spread"]>>("balanced");
  const [duration, setDuration] = useState<number | "">("");
  const [durationTouched, setDurationTouched] = useState(false);
  const [wsDuration, setWsDuration] = useState<number | "">("");
  const [mixMode, setMixMode] = useState<MixMode>("balanced");
  const [custom, setCustom] = useState<Mix>({ easy: 30, medium: 40, hard: 30 });
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [sessions, setSessions] = useState<string[]>([]);
  const [papers, setPapers] = useState<string[]>([]);
  const [avoidUsed, setAvoidUsed] = useState(false);
  const [ordering, setOrdering] = useState<NonNullable<BuilderInput["ordering"]>>("progressive");
  const [seed, setSeed] = useState("");
  const [allowOverBy, setAllowOverBy] = useState(0);
  const [result, setResult] = useState<BuildResponse | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const resultRef = useRef<HTMLDivElement>(null);

  // pick / yearwise
  const [picked, setPicked] = useState<string[]>([]);
  const [pickData, setPickData] = useState<Extract<PickListResponse, { status: "ok" }> | null>(null);
  const [pickLoad, setPickLoad] = useState<"idle" | "loading" | "error">("idle");
  const [pickLoadError, setPickLoadError] = useState("");
  const isWorksheet = kind === "worksheet";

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
  const sessionList = useMemo(() => {
    const counts = new Map<number, number>();
    for (const q of lite.q) counts.set(q[4], (counts.get(q[4]) ?? 0) + 1);
    const known = (SESSION_LABELS as readonly string[]).filter((l) => lite.sessions.includes(l));
    const other = lite.sessions.filter((l) => !known.includes(l));
    return [...known, ...other].map((l) => ({ label: l, n: counts.get(lite.sessions.indexOf(l)) ?? 0 }));
  }, [lite]);

  const mix = method === "quick" ? ("any" as const) : mixOf(mixMode, custom);
  const customSum = custom.easy + custom.medium + custom.hard;
  const sel = useMemo(() => selectionToFilter(index, checked, topicMode), [index, checked, topicMode]);

  // exam time follows the marks until you type your own
  const baseMarks = method === "quick" ? 0 : typeof marks === "number" ? marks : 0;
  const filterValues = { typeIds, years, sessions, papers, avoidUsed };

  // live numbers, from the pool that is already in the browser (nothing hits the database here)
  const live = useDeferredValue({ include: sel.include, exclude: sel.exclude, ...filterValues, method, spread, kind, marks, count, mix });
  const matched = useMemo(
    () => filterLite(lite, filtersFrom(lite, index, { include: live.include, exclude: live.exclude, typeIds: live.typeIds, years: live.years, sessions: live.sessions, papers: live.papers, avoidUsed: live.avoidUsed, recentOnly: live.method === "quick" && live.spread === "recent" })),
    [lite, index, live],
  );
  const est = useMemo(
    () => estimate(matched, { kind: live.kind, method: live.method, targetMarks: typeof live.marks === "number" ? live.marks : null, questionCount: typeof live.count === "number" ? live.count : null, mix: live.mix }),
    [matched, live],
  );
  const filtersActive = typeIds.length + years.length + sessions.length + papers.length > 0 || avoidUsed;
  const nodeCounts = useMemo(() => {
    if (!filtersActive) return null;
    const noTopic = filterLite(lite, filtersFrom(lite, index, { include: [], exclude: [], typeIds, years, sessions, papers, avoidUsed }));
    return countByNode(index, noTopic.map((q) => q[8]));
  }, [filtersActive, lite, index, typeIds, years, sessions, papers, avoidUsed]);

  const autoMinutes = isWorksheet ? "" : (method === "quick" ? est.marks : baseMarks) > 0 ? suggestedMinutes(method === "quick" ? est.marks : baseMarks) : "";
  const shownDuration = durationTouched ? duration : autoMinutes;

  const errors: Record<string, string> = {};
  if (!title.trim()) errors.title = "give your paper a name.";
  if (method === "quick") {
    if (count === "" || count < LIMITS.minQuestions || count > LIMITS.maxQuestions) errors.count = `pick between ${LIMITS.minQuestions} and ${LIMITS.maxQuestions} questions.`;
  } else if (marks === "" || marks < LIMITS.minMarks || marks > LIMITS.maxMarks) {
    errors.marks = `pick between ${LIMITS.minMarks} and ${LIMITS.maxMarks} marks.`;
  }
  if (!isWorksheet && (shownDuration === "" || shownDuration < LIMITS.minMinutes || shownDuration > LIMITS.maxMinutes)) errors.duration = `pick between ${LIMITS.minMinutes} and ${LIMITS.maxMinutes} minutes.`;
  if (isWorksheet && wsDuration !== "" && (wsDuration < LIMITS.minMinutes || wsDuration > LIMITS.maxMinutes)) errors.duration = `leave it empty, or pick ${LIMITS.minMinutes} to ${LIMITS.maxMinutes} minutes.`;
  if (method !== "quick" && mixMode === "custom" && customSum !== 100) errors.mix = `easy + medium + hard is ${customSum}%. make it 100%.`;
  if (seed && !/^\d{1,10}$/.test(seed)) errors.seed = "the seed is a whole number (or leave it empty).";
  const setupOk = Object.keys(errors).length === 0;

  function payload(over: Partial<BuilderInput>): BuilderInput {
    return {
      syllabusId: syllabus.id,
      title: title.trim(),
      kind,
      method,
      durationMinutes: isWorksheet ? (wsDuration === "" ? null : Number(wsDuration)) : Number(shownDuration),
      targetMarks: method === "quick" ? null : Number(marks),
      questionCount: method === "quick" ? Number(count) : null,
      spread,
      allowOverBy,
      mix,
      types: typeIds,
      include: sel.include,
      exclude: sel.exclude,
      years,
      sessions,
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
      if (!durationTouched) over.durationMinutes = suggestedMinutes(fix.marks);
    } else if (fix.kind === "allowOver") {
      setAllowOverBy(fix.extra);
      over.allowOverBy = fix.extra;
    } else if (fix.kind === "anyDifficulty") {
      setMixMode("any");
      over.mix = "any";
      if (method === "mix") {
        setMethod("marks");
        over.method = "marks";
      }
      if (spread === "hardest") {
        setSpread("balanced");
        over.spread = "balanced";
      }
    } else if (fix.kind === "allTopics") {
      setChecked(new Set());
      over.include = [];
      over.exclude = [];
    } else if (fix.kind === "anyType") {
      setTypeIds([]);
      over.types = [];
    } else if (fix.kind === "allSources") {
      setYears([]);
      setPapers([]);
      setSessions([]);
      over.years = [];
      over.papers = [];
      over.sessions = [];
      if (spread === "recent") {
        setSpread("balanced");
        over.spread = "balanced";
      }
    } else if (fix.kind === "includeUsed") {
      setAvoidUsed(false);
      over.avoidUsed = false;
    } else if (fix.kind === "fewerQuestions") {
      setCount(fix.count);
      over.questionCount = fix.count;
    }
    build(over);
  }

  function chooseMethod(m: typeof method) {
    setMethod(m);
    if (m === "mix" && mixMode === "any") setMixMode("balanced");
    setResult(null);
    setAllowOverBy(0);
  }

  // ---- pick / yearwise ----
  const loadPicks = useCallback(() => {
    setPickLoad("loading");
    loadPickListAction(syllabus.id).then((res) => {
      if (res.status === "ok") {
        setPickData(res);
        setPickLoad("idle");
      } else {
        setPickLoadError(res.message);
        setPickLoad("error");
      }
    });
  }, [syllabus.id]);
  useEffect(() => {
    if (entry !== "random" && !pickData && pickLoad === "idle") loadPicks();
  }, [entry, pickData, pickLoad, loadPicks]);

  const pickRows = useMemo(() => (pickData ? toPickRows(pickData.pool, pickData.meta) : []), [pickData]);
  const openedRef = useRef(false);
  useEffect(() => {
    if (!open || !pickData || openedRef.current) return;
    openedRef.current = true;
    setPicked(
      pickRows
        .filter((r) => r.year === open.year && r.sessionId === open.sessionId && r.paper === open.paper_number && r.variant === open.variant)
        .sort(comparePick)
        .map((r) => r.id),
    );
  }, [open, pickData, pickRows]);
  const pickedMarks = useMemo(() => totalMarks(pickRows, picked), [pickRows, picked]);
  const typeNames = useMemo(() => new Map(types.map((t) => [t.id, t.name])), [types]);
  const pickFilters: PickFilterValues = entry === "yearwise" ? NO_PICKS : { include: sel.include, exclude: sel.exclude, ...filterValues };
  const pickedKnown = picked.filter((id) => pickRows.some((r) => r.id === id));
  const pickDuration = isWorksheet ? (wsDuration === "" ? null : Number(wsDuration)) : durationTouched && duration !== "" ? Number(duration) : suggestedMinutes(Math.max(1, pickedMarks));

  function buildPicked() {
    setPickError(null);
    if (!title.trim()) return setPickError("give your paper a name.");
    if (picked.length === 0) return setPickError("tick at least one question.");
    startTransition(async () => {
      const res = await buildPickedPaperAction({ syllabusId: syllabus.id, title: title.trim(), kind, mode: entry === "yearwise" ? "yearwise" : "pick", durationMinutes: pickDuration, questionIds: picked });
      // a success redirects; anything that comes back is a problem to show
      if (res) setPickError(res.message);
    });
  }

  const steps: Array<{ n: Step | 1; label: string; color: string }> = [
    { n: 1, label: syllabus.code, color: "var(--color-c1)" },
    { n: 2, label: topicsUsable ? "topics" : "topics (all)", color: "var(--color-c2)" },
    { n: 3, label: "set it up", color: "var(--color-c4)" },
    { n: 4, label: "build", color: "var(--color-c6)" },
  ];

  // ---- shared pieces ----
  const topicBody = topicsUsable ? (
    <TopicTree index={index} checked={checked} onChange={(c) => { setChecked(c); setResult(null); }} mode={topicMode} onMode={(m) => { setTopicMode(m); setChecked(new Set()); setResult(null); }} counts={nodeCounts} />
  ) : (
    <p className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/65">topics for this syllabus aren&apos;t sorted yet, so every question is in play.</p>
  );

  const filterChips = (
    <>
      {types.length > 1 ? <ChipGroup legend="question types" hint="none = any type" items={types.map((t) => ({ key: t.id, label: t.name.toLowerCase(), count: t.questions }))} selected={typeIds} onChange={(v) => { setTypeIds(v); setResult(null); }} color="var(--color-c5)" /> : null}
      {yearList.length > 1 ? <ChipGroup legend="years" hint="none = every year" items={yearList.map(([y, n]) => ({ key: String(y), label: String(y), count: n }))} selected={years.map(String)} onChange={(v) => { setYears(v.map(Number)); setResult(null); }} color="var(--color-c1)" /> : null}
      {sessionList.length > 1 ? <ChipGroup legend="session" hint="none = every session" items={sessionList.map((s) => ({ key: s.label, label: s.label.toLowerCase(), count: s.n }))} selected={sessions} onChange={(v) => { setSessions(v); setResult(null); }} color="var(--color-c2)" /> : null}
      {paperList.length > 1 ? <ChipGroup legend="papers" hint="none = every paper" items={paperList.map(([p, n]) => ({ key: p, label: /^\d+$/.test(p) ? `paper ${p}` : p, count: n }))} selected={papers} onChange={(v) => { setPapers(v); setResult(null); }} color="var(--color-c4)" /> : null}
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-white/[0.04] p-4">
        <input type="checkbox" checked={avoidUsed} onChange={(e) => { setAvoidUsed(e.target.checked); setResult(null); }} className="mt-1 size-4 accent-[var(--color-c6)]" />
        <span>
          <span className="block font-semibold">avoid questions i&apos;ve used</span>
          <span className="block text-sm text-white/55">{pool.used > 0 ? `skips the ${pool.used} you've already downloaded.` : "you haven't downloaded any of these yet, so nothing to skip."}</span>
        </span>
      </label>
    </>
  );

  const topicsLabel = topicsUsable ? describeSelection(index, checked, topicMode) : "everything";
  const strip = (
    <EstimateStrip questions={est.questions} marks={est.marks} minutes={est.minutes} available={est.available.questions} enough={est.enough} reason={est.reason} worksheet={isWorksheet} />
  );

  return (
    <div>
      {/* what are we making, and how */}
      <div className="grid gap-5 rounded-3xl border border-white/10 bg-[#0d0d0d] p-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:p-5">
        <Choice legend="how do you want to build it?" value={entry} onChange={(e) => { setEntry(e); setResult(null); setPickError(null); }} options={ENTRIES} />
        <Choice legend="what is it?" value={kind} onChange={(k) => { setKind(k); setResult(null); }} options={KINDS} cols="sm:grid-cols-2" />
      </div>

      {entry === "random" ? (
        <nav aria-label="builder steps" className="-mx-4 mt-5 overflow-x-auto px-4 pb-2">
          <ol className="flex min-w-max gap-2">
            {steps.map((s) => {
              const current = s.n === step;
              const done = s.n === 1 || (typeof s.n === "number" && s.n < step);
              const cls = cn("flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors", current ? "border-transparent text-black" : "border-white/15 text-white/75 hover:border-white/40");
              const content = (
                <>
                  <span className="font-display text-lg font-extrabold leading-none" style={{ color: current ? "#000" : s.color }}>{done && !current ? "✓" : s.n}</span>
                  <span>{s.label}</span>
                </>
              );
              return (
                <li key={s.n}>
                  {s.n === 1 ? (
                    <Link href={isWorksheet ? "/generate?kind=worksheet" : "/generate"} className={cls} aria-label={`change syllabus (now ${syllabus.code})`}>{content}</Link>
                  ) : (
                    <button type="button" className={cls} style={current ? { background: s.color } : undefined} aria-current={current ? "step" : undefined} onClick={() => setStep(s.n as Step)}>{content}</button>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      ) : null}

      <div className={cn("grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]", entry === "random" ? "mt-3" : "mt-5")}>
        <div className="min-w-0">
          {entry === "random" && step === 2 ? (
            <Panel title="which topics?" kicker={topicsUsable ? "tick the chapters, topics or subtopics you want. or flip it and tick what to skip." : "topics for this syllabus aren't sorted yet, so we'll pull from everything. no stress."} footer={<NextButton onClick={() => setStep(3)}>next: set it up →</NextButton>}>
              <div className="grid gap-4">
                {strip}
                {topicBody}
              </div>
            </Panel>
          ) : null}

          {entry === "random" && step === 3 ? (
            <Panel
              title={isWorksheet ? "set up the worksheet" : "set it up"}
              kicker={isWorksheet ? "no time limit needed. pick how many questions, or roughly how many marks." : topicsUsable ? "name it, pick the marks and the vibe. that's it." : "topics aren't sorted for this syllabus yet, so we use them all. name it, pick the marks and the vibe."}
              footer={<NextButton onClick={() => setupOk && setStep(4)} disabled={!setupOk}>next: build →</NextButton>}
            >
              <div className="grid gap-7">
                <FieldBox label={isWorksheet ? "worksheet name" : "paper name"} htmlFor="title" error={errors.title}>
                  <input id="title" value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} className={inputCls} aria-invalid={Boolean(errors.title)} />
                </FieldBox>

                <Choice legend="how should we size it?" value={method} onChange={chooseMethod} options={METHODS} />

                <div className="grid gap-5 sm:grid-cols-2">
                  {method === "quick" ? (
                    <FieldBox label="how many questions" htmlFor="count" error={errors.count} hint={`${est.available.questions.toLocaleString("en-IN")} match right now.`}>
                      <input id="count" type="number" inputMode="numeric" min={LIMITS.minQuestions} max={LIMITS.maxQuestions} value={count} onChange={(e) => { setCount(e.target.value === "" ? "" : Math.round(Number(e.target.value))); setResult(null); }} className={inputCls} aria-invalid={Boolean(errors.count)} />
                      <input type="range" aria-label="number of questions slider" min={LIMITS.minQuestions} max={Math.max(5, Math.min(LIMITS.maxQuestions, est.available.questions || 20))} value={typeof count === "number" ? Math.min(count, LIMITS.maxQuestions) : 1} onChange={(e) => { setCount(Number(e.target.value)); setResult(null); }} className="mt-3 w-full accent-[var(--color-c6)]" />
                    </FieldBox>
                  ) : (
                    <FieldBox label={isWorksheet ? "roughly how many marks" : "total marks"} htmlFor="marks" error={errors.marks} hint={isWorksheet ? "a worksheet can land a little under." : `never goes over this. ${pool.marks.toLocaleString("en-IN")} marks in the bank.`}>
                      <input id="marks" type="number" inputMode="numeric" min={LIMITS.minMarks} max={LIMITS.maxMarks} value={marks} onChange={(e) => { setMarks(e.target.value === "" ? "" : Math.round(Number(e.target.value))); setResult(null); setAllowOverBy(0); }} className={inputCls} aria-invalid={Boolean(errors.marks)} />
                      <input type="range" aria-label="total marks slider" min={5} max={Math.max(10, Math.min(150, pool.marks))} value={typeof marks === "number" ? marks : 0} onChange={(e) => { setMarks(Number(e.target.value)); setResult(null); setAllowOverBy(0); }} className="mt-3 w-full accent-[var(--color-c6)]" />
                    </FieldBox>
                  )}
                  {isWorksheet ? (
                    <FieldBox label="time (optional)" htmlFor="ws-duration" error={errors.duration} hint="leave it empty for no time limit.">
                      <input id="ws-duration" type="number" inputMode="numeric" min={LIMITS.minMinutes} max={LIMITS.maxMinutes} value={wsDuration} placeholder="no limit" onChange={(e) => setWsDuration(e.target.value === "" ? "" : Math.round(Number(e.target.value)))} className={inputCls} aria-invalid={Boolean(errors.duration)} />
                    </FieldBox>
                  ) : (
                    <FieldBox
                      label="time (minutes)"
                      htmlFor="duration"
                      error={errors.duration}
                      hint={durationTouched ? <button type="button" className="underline underline-offset-2 hover:text-white" onClick={() => setDurationTouched(false)}>use the suggested time</button> : "auto: about 1.2 minutes a mark."}
                    >
                      <input id="duration" type="number" inputMode="numeric" min={LIMITS.minMinutes} max={LIMITS.maxMinutes} value={shownDuration} onChange={(e) => { setDurationTouched(true); setDuration(e.target.value === "" ? "" : Math.round(Number(e.target.value))); }} className={inputCls} aria-invalid={Boolean(errors.duration)} />
                    </FieldBox>
                  )}
                </div>

                {method === "quick" ? (
                  <Choice legend="spread" value={spread} onChange={(s) => { setSpread(s); setResult(null); }} options={SPREADS} />
                ) : (
                  <fieldset>
                    <legend className="label mb-3 text-white/55">{method === "mix" ? "difficulty mix" : "difficulty vibe"}</legend>
                    <div className={cn("grid grid-cols-2 gap-2", method === "mix" ? "sm:grid-cols-4" : "sm:grid-cols-5")}>
                      {[
                        ...MIX_PRESETS.map((p) => ({ id: p.id as MixMode, label: `${p.label} ${p.emoji}`, sub: `${p.mix.easy}/${p.mix.medium}/${p.mix.hard}` })),
                        ...(method === "mix" ? [] : [{ id: "any" as MixMode, label: "any 🤷", sub: "no split" }]),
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
                            <p className="mt-1 text-xs text-white/40">{est.available.byDifficulty[d]} marks in the bank</p>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {errors.mix ? <p role="alert" className="mt-2 text-[13px] text-[var(--color-c3)]">{errors.mix}</p> : null}
                  </fieldset>
                )}

                {strip}
                <div className="grid gap-7">{filterChips}</div>

                <details className="group rounded-2xl border border-white/10 px-4 py-3">
                  <summary className="label flex cursor-pointer items-center justify-between text-white/60">
                    nerd settings <span aria-hidden="true" className="transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <FieldBox label="question order" htmlFor="ordering">
                      <select id="ordering" value={ordering} onChange={(e) => setOrdering(e.target.value as typeof ordering)} className={cn(inputCls, "[&>option]:bg-[#141416]")}>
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

          {entry === "random" && step === 4 ? (
            <Panel title="build it" kicker="real past-paper questions, marks added up for you. never padded with filler.">
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <Fact k="type" v={isWorksheet ? "worksheet" : "exam paper"} />
                {method === "quick" ? <Fact k="questions" v={`${count}`} /> : <Fact k="marks" v={`${marks}${allowOverBy ? ` (+${allowOverBy})` : ""}`} />}
                <Fact k="time" v={isWorksheet ? (wsDuration === "" ? "no limit" : `${wsDuration} min`) : `${shownDuration} min`} />
                <Fact k={method === "quick" ? "spread" : "vibe"} v={method === "quick" ? SPREADS.find((s) => s.id === spread)!.label : mix === "any" ? "any" : `${mix.easy}/${mix.medium}/${mix.hard}`} />
                <Fact k="topics" v={topicsLabel} />
                <Fact k="years" v={years.length ? [...years].sort((a, b) => a - b).join(", ") : "all"} />
                <Fact k="sessions" v={sessions.length ? sessions.join(", ").toLowerCase() : "all"} />
                <Fact k="types" v={typeIds.length ? `${typeIds.length} picked` : "any"} />
              </dl>
              <div className="mt-5">{strip}</div>
              <button type="button" onClick={() => build()} disabled={pending} className="mt-6 flex w-full items-center justify-center gap-3 rounded-full bg-[var(--color-c6)] px-6 py-4 text-lg font-bold text-black transition-transform hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-60">
                {pending ? (<><Spinner className="size-5" /> building…</>) : isWorksheet ? "build my worksheet ✨" : "build my paper ✨"}
              </button>
              <div ref={resultRef} tabIndex={-1} aria-live="polite" className="outline-none">
                {result ? <ResultBox result={result} pending={pending} onFix={applyFix} onKeep={(s) => build({ accept: true, seed: s })} onAdjust={() => setStep(3)} /> : null}
              </div>
            </Panel>
          ) : null}

          {entry !== "random" ? (
            <PickPanel
              entry={entry}
              rows={pickRows}
              pool={pickData?.pool ?? null}
              index={index}
              typeNames={typeNames}
              filters={pickFilters}
              sources={sources}
              open={open}
              selected={picked}
              setSelected={(ids) => { setPicked(ids); setPickError(null); }}
              filterBody={<>{topicBody}{filterChips}</>}
              status={pickLoad === "loading" || (!pickData && pickLoad === "idle") ? { kind: "loading" } : pickLoad === "error" ? { kind: "error", message: pickLoadError, retry: loadPicks } : { kind: "ready" }}
            />
          ) : null}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          {entry === "random" ? (
            <PaperCard
              syllabus={syllabus}
              kind={kind}
              title={title}
              big={method === "quick" ? { label: "questions", value: typeof count === "number" ? count : null } : { label: isWorksheet ? "marks (rough)" : "total", value: typeof marks === "number" ? marks : null }}
              time={isWorksheet ? (wsDuration === "" ? null : Number(wsDuration)) : shownDuration === "" ? null : Number(shownDuration)}
              mix={mix}
              topics={topicsLabel}
              pool={pool}
              estimate={{ questions: est.questions, marks: est.marks, minutes: est.minutes, enough: est.enough }}
            />
          ) : (
            <PickSummary
              kind={kind}
              title={title}
              setTitle={setTitle}
              count={pickedKnown.length}
              marks={pickedMarks}
              duration={isWorksheet ? wsDuration : durationTouched ? duration : pickedMarks > 0 ? suggestedMinutes(pickedMarks) : ""}
              setDuration={(v) => (isWorksheet ? setWsDuration(v) : (setDurationTouched(true), setDuration(v)))}
              pending={pending}
              error={pickError}
              onBuild={buildPicked}
              onClear={() => setPicked([])}
              tooMany={picked.length > LIMITS.maxPicked}
            />
          )}
        </aside>
      </div>

      {entry !== "random" && picked.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/15 bg-black/90 px-4 py-3 backdrop-blur lg:hidden">
          <a href="#pick-summary" className="flex items-center justify-between gap-3 rounded-full bg-[var(--color-c6)] px-5 py-3 font-bold text-black">
            <span>{picked.length} picked · {pickedMarks} marks</span>
            <span>build it →</span>
          </a>
        </div>
      ) : null}
    </div>
  );
}

function ResultBox({ result, pending, onFix, onKeep, onAdjust }: { result: BuildResponse; pending: boolean; onFix: (f: Fix) => void; onKeep: (seed: number) => void; onAdjust: () => void }) {
  if (result.status !== "short") {
    return <div role="alert" className="mt-6 rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">{result.message}</div>;
  }
  const empty = result.questionCount === 0;
  const q = (n: number) => `${n} ${n === 1 ? "question" : "questions"}`;
  return (
    <div className="mt-6 rounded-3xl border border-[var(--color-c1)]/40 bg-[var(--color-c1)]/[0.06] p-5">
      <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">
        {empty ? "the bank can't make this one yet 😅" : result.askedQuestions !== null ? `close: ${q(result.questionCount)} of ${result.askedQuestions}` : `close: ${result.totalMarks} of ${result.targetMarks} marks`}
      </p>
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
            keep it anyway ({result.totalMarks} marks, {q(result.questionCount)})
          </button>
        ) : null}
        <button type="button" onClick={onAdjust} className="rounded-full px-4 py-2 text-sm font-semibold text-white/70 hover:bg-white/5 hover:text-white">adjust settings</button>
      </div>
    </div>
  );
}

function PaperCard({
  syllabus,
  kind,
  title,
  big,
  time,
  mix,
  topics,
  pool,
  estimate,
}: {
  syllabus: BuilderSyllabus;
  kind: "exam" | "worksheet";
  title: string;
  big: { label: string; value: number | null };
  time: number | null;
  mix: Mix | "any";
  topics: string;
  pool: BuilderPool;
  estimate: { questions: number; marks: number; minutes: number; enough: boolean };
}) {
  return (
    <div className="relative overflow-hidden rounded-[22px] bg-[#fbfaf6] p-6 text-[#111] shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="-rotate-[28deg] font-display text-[96px] font-extrabold tracking-[-0.06em] text-black/[0.045]">papawiz</span>
      </div>
      <p className="label relative text-black/50">your {kind === "worksheet" ? "worksheet" : "paper"} · {syllabus.code} {syllabus.subject.toLowerCase()}</p>
      <p className="relative mt-2 break-words font-display text-2xl font-extrabold leading-tight tracking-[-0.04em]">{title || (kind === "worksheet" ? "untitled worksheet" : "untitled paper")}</p>
      <div className="relative mt-5 grid grid-cols-2 gap-3 border-y-2 border-black py-4">
        <div>
          <p className="label text-black/50">{big.label}</p>
          <p className="font-display text-4xl font-extrabold tabular-nums">{big.value ?? "–"}</p>
        </div>
        <div>
          <p className="label text-black/50">time</p>
          <p className="font-display text-4xl font-extrabold tabular-nums">
            {time ?? (kind === "worksheet" ? "∞" : "–")}
            {time ? <span className="text-lg text-black/40"> min</span> : null}
          </p>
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
      <div className="relative mt-4">
        <p className="label text-black/50">you&apos;d get</p>
        <p className="mt-1 text-sm font-semibold">
          {estimate.questions > 0 ? `about ${estimate.questions} questions · ${estimate.marks} marks${kind === "exam" ? ` · ~${estimate.minutes} min` : ""}` : "nothing yet. loosen a filter."}
        </p>
        {!estimate.enough && estimate.questions > 0 ? <p className="mt-1 text-xs font-semibold text-[#b45309]">the bank is a bit short for this. we&apos;ll explain when you build.</p> : null}
      </div>
      <p className="label relative mt-5 text-black/40">bank: {pool.questions.toLocaleString("en-IN")} questions · {pool.marks.toLocaleString("en-IN")} marks</p>
    </div>
  );
}

function PickSummary({
  kind,
  title,
  setTitle,
  count,
  marks,
  duration,
  setDuration,
  pending,
  error,
  onBuild,
  onClear,
  tooMany,
}: {
  kind: "exam" | "worksheet";
  title: string;
  setTitle: (t: string) => void;
  count: number;
  marks: number;
  duration: number | "";
  setDuration: (v: number | "") => void;
  pending: boolean;
  error: string | null;
  onBuild: () => void;
  onClear: () => void;
  tooMany: boolean;
}) {
  const worksheet = kind === "worksheet";
  return (
    <div id="pick-summary" className="scroll-mt-24 rounded-[22px] bg-[#fbfaf6] p-6 text-[#111] shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
      <p className="label text-black/50">your {worksheet ? "worksheet" : "paper"} · hand-picked</p>
      <label htmlFor="pick-title" className="label mt-4 block text-black/50">name</label>
      <input id="pick-title" value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} className="mt-1.5 h-11 w-full rounded-xl border border-black/20 bg-white px-3 text-[15px] text-black focus:border-black focus:outline-none focus:ring-4 focus:ring-black/10" />
      <div className="mt-5 grid grid-cols-2 gap-3 border-y-2 border-black py-4">
        <div>
          <p className="label text-black/50">questions</p>
          <p className="font-display text-4xl font-extrabold tabular-nums">{count}</p>
        </div>
        <div>
          <p className="label text-black/50">marks</p>
          <p className="font-display text-4xl font-extrabold tabular-nums">{marks}</p>
        </div>
      </div>
      <label htmlFor="pick-time" className="label mt-4 block text-black/50">{worksheet ? "time (optional)" : "time (minutes)"}</label>
      <input id="pick-time" type="number" inputMode="numeric" min={LIMITS.minMinutes} max={LIMITS.maxMinutes} value={duration} placeholder={worksheet ? "no limit" : ""} onChange={(e) => setDuration(e.target.value === "" ? "" : Math.round(Number(e.target.value)))} className="mt-1.5 h-11 w-full rounded-xl border border-black/20 bg-white px-3 text-[15px] text-black focus:border-black focus:outline-none focus:ring-4 focus:ring-black/10" />
      {tooMany ? <p role="alert" className="mt-3 text-sm font-semibold text-[#b91c1c]">that&apos;s a lot. {LIMITS.maxPicked} questions is the most per paper.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-[#b91c1c]">{error}</p> : null}
      <button type="button" onClick={onBuild} disabled={pending || count === 0 || tooMany} className="mt-5 flex w-full items-center justify-center gap-3 rounded-full bg-black px-6 py-3.5 text-base font-bold text-white transition-transform hover:-translate-y-0.5 disabled:opacity-40">
        {pending ? (<><Spinner className="size-5" /> saving…</>) : worksheet ? "make my worksheet ✨" : "make my paper ✨"}
      </button>
      {count > 0 ? (
        <button type="button" onClick={onClear} className="mt-3 w-full text-center text-sm font-semibold text-black/60 underline underline-offset-2 hover:text-black">untick everything</button>
      ) : (
        <p className="mt-3 text-center text-sm text-black/50">tick questions on the left to start.</p>
      )}
    </div>
  );
}
