"use client";

import { unstable_rethrow } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { buildPickedPaperAction, loadPickListAction, type PickListResponse } from "./actions";
import { comparePick, toPickRows, totalMarks } from "./pick";
import { LIMITS, suggestedMinutes } from "./request";
import type { BuilderSource, Entry } from "./types";
import type { BuilderState } from "./useBuilder";

/** The ticked questions: loads the list the first time it is needed, ticks an opened past paper, saves the paper. */
export function usePicked(b: BuilderState, entry: Entry, open: BuilderSource | null) {
  const [picked, setPicked] = useState<string[]>([]);
  const [data, setData] = useState<Extract<PickListResponse, { status: "ok" }> | null>(null);
  const [load, setLoad] = useState<"idle" | "loading" | "error">("idle");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const syllabusId = b.syllabus.id;
  const fetchList = useCallback(() => {
    setLoad("loading");
    loadPickListAction(syllabusId)
      .catch((): PickListResponse => ({ status: "error", message: "couldn't load the questions. check your internet." }))
      .then((res) => {
        if (res.status === "ok") {
          setData(res);
          setLoad("idle");
        } else {
          setLoadError(res.message);
          setLoad("error");
        }
      });
  }, [syllabusId]);
  useEffect(() => {
    if (entry !== "random" && !data && load === "idle") fetchList();
  }, [entry, data, load, fetchList]);

  const rows = useMemo(() => (data ? toPickRows(data.pool, data.meta) : []), [data]);
  const opened = useRef(false);
  useEffect(() => {
    if (!open || !data || opened.current) return;
    opened.current = true;
    setPicked(
      rows
        .filter((r) => r.year === open.year && r.sessionId === open.sessionId && r.paper === open.paper_number && r.variant === open.variant)
        .sort(comparePick)
        .map((r) => r.id),
    );
  }, [open, data, rows]);

  const marks = useMemo(() => totalMarks(rows, picked), [rows, picked]);
  const typed = b.isWorksheet ? b.duration : b.examTime;
  const duration = b.isWorksheet ? b.duration : (b.examTime ?? (marks > 0 ? suggestedMinutes(marks) : ""));
  const tooMany = picked.length > LIMITS.maxPicked;

  function build() {
    setError(null);
    if (!b.title.trim()) {
      setError("give your paper a name.");
      return b.setFocus({ id: "pick-title" });
    }
    if (picked.length === 0) return setError("tick at least one question.");
    const durationMinutes = typed === "" || typed === null ? (b.isWorksheet ? null : suggestedMinutes(Math.max(1, marks))) : Number(typed);
    startTransition(async () => {
      try {
        const res = await buildPickedPaperAction({ syllabusId, title: b.title.trim(), kind: b.kind, mode: entry === "yearwise" ? "yearwise" : "pick", durationMinutes, questionIds: picked });
        // a success redirects; anything that comes back is a problem to show
        if (!res) return;
        setError(res.message);
        if (res.status === "invalid" && res.fieldErrors.durationMinutes) b.setFocus({ id: "pick-time" });
      } catch (e) {
        unstable_rethrow(e);
        setError("couldn't reach papawiz. check your internet and try again.");
      }
    });
  }

  return {
    rows,
    pool: data?.pool ?? null,
    picked,
    setPicked: (ids: string[]) => { setPicked(ids); setError(null); },
    marks,
    duration,
    tooMany,
    error,
    pending,
    build,
    status:
      load === "error"
        ? ({ kind: "error", message: loadError, retry: fetchList } as const)
        : data
          ? ({ kind: "ready" } as const)
          : ({ kind: "loading" } as const),
  };
}

export type PickedState = ReturnType<typeof usePicked>;
