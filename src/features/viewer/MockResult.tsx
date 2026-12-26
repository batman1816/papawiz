"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { DialogTitle } from "./Dialog";
import { GradeLine } from "./Grades";
import { gradeFor } from "./grades";
import { Icon } from "./icons";
import { lengthText, timeUsed, type Mock } from "./mock";
import { markMockAction, type MockAnswer } from "./mock-actions";
import type { ViewerPaper } from "./paper";

const TITLES = { finished: ["pens down.", "now the scary part: marking it."], time_up: ["time's up.", "pens down. breathe."], left_fullscreen: ["mock over.", "you left full screen, so it ended there."] } as const;

type Props = {
  mock: Mock;
  paper: ViewerPaper;
  done: boolean;
  signInHref: string;
  onMarked: (mock: Mock) => void;
  onScheme: () => void;
  onDone: () => void;
  onClose: () => void;
};

/** After a mock: how long it took, and what to do next. */
export function MockResult({ mock, paper, done, signInHref, onMarked, onScheme, onDone, onClose }: Props) {
  const [typed, setTyped] = useState(mock.mark === null ? "" : String(mock.mark));
  const [problem, setProblem] = useState<Extract<MockAnswer, { ok: false }> | null>(null);
  const [saving, save] = useTransition();
  const [title, line] = TITLES[mock.reason ?? "finished"];
  // only official boundaries of this very paper, out of the same marks
  const table = mock.mark === null ? undefined : paper.boundaries.find((b) => b.scope === "paper" && b.max_mark === mock.marks);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!typed) return setProblem({ ok: false, message: "type your mark first." });
    if (Number(typed) > mock.marks) return setProblem({ ok: false, message: `the max is ${mock.marks}. nice try.` });
    setProblem(null);
    save(async () => {
      const answer = await markMockAction({ id: mock.id, mark: Number(typed) }).catch((): MockAnswer => ({ ok: false, message: "couldn't save that. check your internet and try again." }));
      if (answer.ok) onMarked(answer.mock);
      else setProblem(answer);
    });
  }

  return (
    <>
      <DialogTitle id="mock-title" sub={line}>{title}</DialogTitle>
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
        <p className="text-white/70">time used</p>
        <p className="font-mono text-3xl font-semibold">{timeUsed(mock)}<span className="text-base font-normal text-white/60"> of {lengthText(mock.minutes)}</span></p>
      </div>
      {paper.scheme ? <Button size="lg" className="w-full" onClick={onScheme}>open the mark scheme</Button> : <p className="text-white/70">no mark scheme for this paper yet.</p>}
      <form onSubmit={submit} noValidate>
        <label htmlFor="mock-mark" className="font-semibold">your mark</label>
        <div className="mt-1.5 flex items-center gap-2">
          <input
            id="mock-mark" inputMode="numeric" autoComplete="off" maxLength={4} value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} aria-invalid={problem ? true : undefined} aria-describedby="mock-mark-line"
            className="h-11 w-24 rounded-xl border border-line-strong bg-white/[0.04] px-3 text-center font-mono text-base text-white focus:border-white focus:outline-none focus:ring-4 focus:ring-white/15 aria-invalid:border-danger"
          />
          <span className="font-mono text-base text-white/60">/ {mock.marks}</span>
          <Button type="submit" variant="secondary" disabled={saving} className="ml-auto">{saving ? "saving…" : "save mark"}</Button>
        </div>
        <p id="mock-mark-line" role="status" className="mt-2 min-h-5">
          {problem ? <span className="text-danger">{problem.message} {problem.signIn ? <Link href={signInHref} className="font-semibold underline underline-offset-4">sign in</Link> : null}</span> : null}
          {!problem && mock.mark !== null ? <>saved: {mock.mark} / {mock.marks}, {Math.round((mock.mark / mock.marks) * 100)}%. {table ? <GradeLine {...gradeFor(table.grades, mock.mark)} /> : null}</> : null}
        </p>
      </form>
      <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
        <button type="button" aria-pressed={done} onClick={onDone} className={buttonClass(done ? "white" : "secondary", "md", "[--tick:#fff]")}><Icon name={done ? "doneOn" : "done"} />{done ? "done" : "mark as done"}</button>
        <Button variant="ghost" onClick={onClose}>back to the paper</Button>
      </div>
    </>
  );
}
