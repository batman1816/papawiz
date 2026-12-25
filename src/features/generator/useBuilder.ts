"use client";

import { unstable_rethrow } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { buildPaperAction, type BuildResponse } from "./actions";
import { estimate, filterLite, filtersFrom, type LitePool } from "./estimate";
import { sourceLabel } from "./pick";
import { LIMITS, SESSION_LABELS, suggestedMinutes, type BuilderInput, type Mix } from "./request";
import { FIELD_IDS, fieldFromServer, isInMoreOptions, methodOf, mixOf, setupErrors, type FieldKey, type MixMode, type Sizing } from "./setup";
import type { Fix } from "./shortfall";
import { buildTreeIndex, countByNode, describeSelection, selectionToFilter, type TopicMode } from "./tree";
import type { BuilderNode, BuilderPool, BuilderSource, BuilderSyllabus, BuilderType, Kind } from "./types";

export type BuilderProps = {
  syllabus: BuilderSyllabus;
  tree: BuilderNode[];
  sources: BuilderSource[];
  types: BuilderType[];
  pool: BuilderPool;
  lite: LitePool;
  initialKind?: Kind;
  /** A past paper to open straight away, with all its questions ticked. */
  open?: BuilderSource | null;
};

/** Every setting of the builder, the live numbers they give, and the build itself. */
export function useBuilder({ syllabus, tree, sources, types, pool, lite, initialKind = "exam", open = null }: BuilderProps) {
  const index = useMemo(() => buildTreeIndex(tree), [tree]);
  const topicsUsable = tree.some((n) => n.parent_id === null && n.questions > 0);
  const subject = `${syllabus.code} ${syllabus.subject.toLowerCase()}`;
  const defaultTitle = open
    ? `${subject} ${sourceLabel({ year: open.year, session: open.series, paper: open.paper_number, variant: open.variant })}`.slice(0, LIMITS.title)
    : `${subject} practice`;

  const [kind, setKind] = useState<Kind>(initialKind);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [topicMode, setTopicMode] = useState<TopicMode>("include");
  const [title, setTitle] = useState(defaultTitle);
  const [sizing, setSizing] = useState<Sizing>("marks");
  const [marks, setMarks] = useState<number | "">(Math.max(1, Math.min(40, pool.marks || 40)));
  const [count, setCount] = useState<number | "">(Math.max(1, Math.min(10, pool.questions || 10)));
  const [spread, setSpread] = useState<NonNullable<BuilderInput["spread"]>>("balanced");
  // an exam's time follows its marks until you type your own; a worksheet's time is empty until you do
  const [examTime, setExamTime] = useState<number | "" | null>(null);
  const [sheetTime, setSheetTime] = useState<number | "">("");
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

  const [moreOpen, setMoreOpen] = useState(false);
  const [result, setResult] = useState<BuildResponse | null>(null);
  const [pending, startTransition] = useTransition();
  const resultRef = useRef<HTMLDivElement>(null);
  /** The field to move to once the page has drawn it (a new object each time, so the same field works twice). */
  const [focus, setFocus] = useState<{ id: string } | null>(null);

  useEffect(() => {
    if (!result) return;
    resultRef.current?.scrollIntoView({ block: "start" });
    resultRef.current?.focus({ preventScroll: true });
  }, [result]);
  // after the one above on purpose: when an answer names a field, the field gets the focus
  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById(focus.id);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  }, [focus]);

  /** A changed setting makes the last answer out of date. */
  const changes =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setResult(null);
    };

  // what there is to choose from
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

  const method = methodOf(sizing, mixMode);
  const mix = mixOf(sizing, mixMode, custom);
  const sel = useMemo(() => selectionToFilter(index, checked, topicMode), [index, checked, topicMode]);
  const isWorksheet = kind === "worksheet";

  // live numbers, from the pool that is already in the browser (nothing hits the database here)
  const live = useDeferredValue({ include: sel.include, exclude: sel.exclude, typeIds, years, sessions, papers, avoidUsed, method, spread, kind, marks, count, mix });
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

  // if nothing matches yet there are no marks to go by, so guess 4 a question: the build then explains what is missing
  const marksForTime = sizing === "questions" ? est.marks || (count || 0) * 4 : marks || 0;
  const autoTime = marksForTime > 0 ? suggestedMinutes(marksForTime) : "";
  const duration = isWorksheet ? sheetTime : (examTime ?? autoTime);
  const setDuration = (v: number | "") => (isWorksheet ? setSheetTime(v) : setExamTime(v));

  const errors = setupErrors({ kind, sizing, title, marks, count, duration, mixMode, custom, seed });
  const errorKeys = Object.keys(errors) as FieldKey[];

  /** How many of the hidden options are not at their usual value. */
  const changedOptions = [
    title !== defaultTitle,
    isWorksheet ? sheetTime !== "" : examTime !== null,
    sizing === "questions",
    sizing === "marks" && (mixMode === "any" || mixMode === "custom"),
    typeIds.length > 0,
    years.length > 0,
    sessions.length > 0,
    papers.length > 0,
    avoidUsed,
    ordering !== "progressive",
    seed !== "",
  ].filter(Boolean).length;

  function reveal(key: FieldKey) {
    if (isInMoreOptions(key)) setMoreOpen(true);
    setFocus({ id: FIELD_IDS[key] });
  }

  function payload(over: Partial<BuilderInput>): BuilderInput {
    return {
      syllabusId: syllabus.id,
      title: title.trim(),
      kind,
      method,
      durationMinutes: duration === "" ? null : Number(duration),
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
    if (errorKeys[0]) return reveal(errorKeys[0]);
    const input = payload(over);
    startTransition(async () => {
      try {
        const res = await buildPaperAction(input);
        if (!res) return; // on its way to the new paper
        const field = res.status === "invalid" ? fieldFromServer(res.fieldErrors) : null;
        setResult(res);
        if (field) reveal(field);
      } catch (e) {
        unstable_rethrow(e); // a finished paper arrives as a redirect
        setResult({ status: "error", message: "couldn't reach papawiz. check your internet and press the button again." });
      }
    });
  }

  function applyFix(fix: Fix) {
    const over: Partial<BuilderInput> = {};
    if (fix.kind === "lowerTotal") {
      setMarks(fix.marks);
      over.targetMarks = fix.marks;
      if (!isWorksheet && examTime === null) over.durationMinutes = suggestedMinutes(fix.marks);
    } else if (fix.kind === "allowOver") {
      setAllowOverBy(fix.extra);
      over.allowOverBy = fix.extra;
    } else if (fix.kind === "anyDifficulty") {
      setMixMode("any");
      over.mix = "any";
      if (method === "mix") over.method = "marks";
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

  return {
    syllabus, sources, types, pool, index, topicsUsable,
    kind, setKind: changes(setKind), isWorksheet,
    checked, setChecked: changes(setChecked), topicMode, setTopicMode: changes(setTopicMode), nodeCounts,
    topicsLabel: topicsUsable ? describeSelection(index, checked, topicMode) : "everything",
    title, setTitle,
    sizing,
    setSizing: changes((s: Sizing) => { setSizing(s); setAllowOverBy(0); }),
    marks,
    setMarks: changes((m: number | "") => { setMarks(m); setAllowOverBy(0); }),
    count, setCount: changes(setCount),
    spread, setSpread: changes(setSpread),
    duration, setDuration, examTime, clearExamTime: () => setExamTime(null),
    mix, mixMode, setMixMode: changes(setMixMode), custom, setCustom: changes(setCustom),
    filters: { typeIds, years, sessions, papers, avoidUsed },
    setTypeIds: changes(setTypeIds), setYears: changes(setYears), setSessions: changes(setSessions), setPapers: changes(setPapers), setAvoidUsed: changes(setAvoidUsed),
    include: sel.include, exclude: sel.exclude,
    yearList, paperList, sessionList,
    ordering, setOrdering, seed, setSeed, allowOverBy,
    est, errors, changedOptions, moreOpen, setMoreOpen, setFocus,
    result, clearResult: () => setResult(null), resultRef, pending, build, applyFix,
  };
}

export type BuilderState = ReturnType<typeof useBuilder>;
