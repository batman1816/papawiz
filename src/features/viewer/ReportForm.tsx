"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { reportPaperAction, type Saved } from "./actions";
import type { Doc } from "./paper";
import { NOTE_MAX, PROBLEMS, type Problem } from "./report";
import { Choices } from "./ToolPanel";

/** A PDF on screen and the page that is being read. */
export type Spot = { doc: Doc; page: number };

/** "something is wrong with this PDF". The paper and the page go along by themselves. */
export function ReportForm({ spots, reading, hasScheme, signedIn, signInHref, open, onClose }: {
  spots: Spot[];
  /** The PDF the reader was last busy with. */
  reading: string;
  hasScheme: boolean;
  signedIn: boolean;
  signInHref: string;
  open: boolean;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<Saved | null>(null);
  const [sending, send] = useTransition();
  const spot = spots.find((s) => s.doc.id === (picked ?? reading)) ?? spots[0]!;
  const problems = (Object.keys(PROBLEMS) as Problem[]).filter((p) => p !== "wrong_mark_scheme" || hasScheme);

  if (!open && result?.ok) {
    // sent and closed: the next one starts empty
    setResult(null);
    setPicked(null);
    setProblem(null);
    setNote("");
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!problem) return setResult({ ok: false, message: "pick what's wrong first." });
    if (problem === "other" && !note.trim()) return setResult({ ok: false, message: "tell us what's wrong in a few words." });
    setResult(null);
    send(async () => {
      setResult(await reportPaperAction({ file: spot.doc.id, page: spot.page, problem, note }).catch((): Saved => ({ ok: false, message: "couldn't send that. check your internet and try again." })));
    });
  }

  if (!signedIn) {
    return (
      <>
        <p className="font-semibold">sign in to report a problem</p>
        <p className="mt-1 text-white/70">you come straight back to this page.</p>
        <Link href={signInHref} className={buttonClass("white", "md", "mt-3")}>sign in</Link>
      </>
    );
  }
  if (result?.ok) {
    return (
      <div role="status">
        <p className="font-semibold">got it. thank you.</p>
        <p className="mt-1 text-white/70">we&apos;ll check it. you just saved the next person a headache.</p>
        <Button variant="white" className="mt-3" onClick={onClose}>back to the paper</Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      {spots.length > 1 ? (
        <Choices name="report-file" legend="where is the problem?" options={spots.map((s) => ({ value: s.doc.id, text: `${s.doc.label}, page ${s.page}` }))} value={spot.doc.id} onChange={setPicked} />
      ) : (
        <p className="text-white/70">something wrong with the {spot.doc.label}, <span className="whitespace-nowrap">page {spot.page}</span>?</p>
      )}
      <Choices name="report-problem" legend="what's wrong" hideLegend options={problems.map((p) => ({ value: p, text: PROBLEMS[p] }))} value={problem} onChange={(p) => { setProblem(p); setResult(null); }} />
      <div>
        <label htmlFor="report-note" className="text-white/70">{problem === "other" ? "what's wrong?" : "anything to add? (optional)"}</label>
        <Textarea id="report-note" rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1.5 min-h-16" />
      </div>
      {result ? (
        <p role="alert" className="text-danger">
          {result.message} {result.signIn ? <Link href={signInHref} className="font-semibold underline underline-offset-4">sign in</Link> : null}
        </p>
      ) : null}
      <Button type="submit" variant="white" disabled={sending}>{sending ? "sending…" : "send report"}</Button>
    </form>
  );
}
