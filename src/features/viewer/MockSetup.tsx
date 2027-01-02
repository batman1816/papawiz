"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { keyPlace } from "@/features/library/merge";
import { DialogTitle } from "./Dialog";
import { lengthText, timeUsed, type Mock } from "./mock";
import type { ViewerPaper } from "./paper";

export type Facts = { minutes: number | null; marks: number | null };

type Props = {
  paper: ViewerPaper;
  /** The newest one on this paper that is over. */
  last: Mock | null;
  /** One that runs on another paper. */
  elsewhere: Mock | null;
  onEndElsewhere: () => Promise<string | null>;
  /** Why it didn't start, and what was typed for that try. */
  problem: string | null;
  before: Facts | null;
  canFullscreen: boolean;
  signInHref: string;
  onStart: (facts: Facts) => void;
  onLast: () => void;
};

const whole = (text: string, max: number) => (/^[1-9]\d{0,3}$/.test(text) && Number(text) <= max ? Number(text) : null);

/** What a mock is and what it costs, before anything starts. */
export function MockSetup({ paper, last, elsewhere, onEndElsewhere, problem, before, canFullscreen, signInHref, onStart, onLast }: Props) {
  const [typed, setTyped] = useState({ minutes: String(before?.minutes ?? ""), marks: String(before?.marks ?? "") });
  const [tried, setTried] = useState(false);
  const minutes = paper.minutes ?? whole(typed.minutes, 600);
  const marks = paper.marks ?? whole(typed.marks, 1000);
  const title = <DialogTitle id="mock-title" sub="a timed, full-screen run. just you and the paper.">start a mock</DialogTitle>;

  if (!paper.me) {
    return (
      <>
        {title}
        <p className="text-white/80">sign in first, so the timer survives a refresh. you come straight back here.</p>
        <Link href={signInHref} className={buttonClass("primary", "lg", "w-full")}>sign in</Link>
      </>
    );
  }
  if (elsewhere) return <>{title}<Elsewhere mock={elsewhere} onEnd={onEndElsewhere} /></>;

  function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (minutes && marks) onStart({ minutes: paper.minutes ? null : minutes, marks: paper.marks ? null : marks });
  }
  const rules = canFullscreen
    ? ["the page goes full screen.", "you can't pause the timer. not even for snacks.", "leaving full screen ends the mock."]
    : ["this device has no full screen, so it runs right here.", "you can't pause the timer. not even for snacks.", "closing the page doesn't stop the timer."];

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      {title}
      <div>
        <p className="text-base font-semibold">{paper.subject.toLowerCase()}, {paper.name}</p>
        <p className="text-white/70">{[paper.session.toLowerCase(), paper.year].filter(Boolean).join(" ")}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Tile name="minutes" label="time" value={paper.minutes ? lengthText(paper.minutes) : null} unit="minutes" typed={typed.minutes} onType={(v) => setTyped({ ...typed, minutes: v })} wrong={tried && !minutes ? "1 to 600 minutes" : null} />
        <Tile name="marks" label="total marks" value={paper.marks ? String(paper.marks) : null} unit="marks" typed={typed.marks} onType={(v) => setTyped({ ...typed, marks: v })} wrong={tried && !marks ? "1 to 1000 marks" : null} />
      </div>
      {!paper.minutes || !paper.marks ? <p className="-mt-2 text-white/70">{!paper.minutes && !paper.marks ? "we don't have these yet. they're" : "we don't have this one yet. it's"} on the front page of the paper.</p> : null}
      <div className="rounded-2xl border border-c1/30 bg-c1/10 px-4 py-3 text-c1">
        <p className="font-semibold">before you start</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">{rules.map((r) => <li key={r}>{r}</li>)}</ul>
      </div>
      {problem ? <p role="alert" className="text-danger">{problem}</p> : null}
      <Button type="submit" size="lg" className="w-full">start mock{minutes ? ` · ${lengthText(minutes)}` : ""}</Button>
      {last ? (
        <p className="flex flex-wrap items-center justify-between gap-x-3 border-t border-white/10 pt-3 text-white/70">
          <span>last mock: {timeUsed(last)}{last.mark === null ? ", no mark yet" : `, ${last.mark} / ${last.marks}`}</span>
          <button type="button" onClick={onLast} className="h-11 font-semibold text-white underline underline-offset-4">{last.mark === null ? "enter your mark" : "see it"}</button>
        </p>
      ) : null}
    </form>
  );
}

function Tile({ name, label, value, unit, typed, onType, wrong }: { name: string; label: string; value: string | null; unit: string; typed: string; onType: (v: string) => void; wrong: string | null }) {
  const box = "grid content-start gap-1 rounded-2xl border border-white/10 bg-white/[0.04] p-4";
  if (value) return <div className={box}><p className="text-white/70">{label}</p><p className="whitespace-nowrap font-mono text-2xl font-semibold sm:text-3xl">{value}</p></div>;
  return (
    <div className={box}>
      <label htmlFor={`mock-${name}`} className="text-white/70">{label}</label>
      <span className="flex items-baseline gap-2">
        <input
          id={`mock-${name}`} inputMode="numeric" autoComplete="off" maxLength={4} value={typed} onChange={(e) => onType(e.target.value.replace(/\D/g, ""))} aria-invalid={wrong ? true : undefined} aria-describedby={wrong ? `mock-${name}-wrong` : undefined}
          className="h-11 w-full min-w-0 rounded-xl border border-line-strong bg-black px-3 font-mono text-xl font-semibold text-white focus:border-white focus:outline-none focus:ring-4 focus:ring-white/15 aria-invalid:border-danger"
        />
        <span className="text-xs text-white/60">{unit}</span>
      </span>
      {wrong ? <span id={`mock-${name}-wrong`} role="alert" className="text-xs text-danger">{wrong}</span> : null}
    </div>
  );
}

/** One mock at a time: the way to the other one, or the end of it. */
function Elsewhere({ mock, onEnd }: { mock: Mock; onEnd: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const place = keyPlace(mock.key);
  return (
    <>
      <p className="text-white/80">you already have one running: <b className="font-semibold text-white">{place.name}</b>. one at a time.</p>
      {problem ? <p role="alert" className="text-danger">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Link href={place.href} className={buttonClass("white")}>go to that paper</Link>
        <Button
          variant="secondary" disabled={busy}
          onClick={async () => {
            setBusy(true);
            setProblem(await onEnd());
            setBusy(false);
          }}
        >
          {busy ? "ending…" : "end that one"}
        </Button>
      </div>
    </>
  );
}
