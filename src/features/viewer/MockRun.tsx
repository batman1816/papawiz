"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { Dialog, DialogTitle } from "./Dialog";
import { clockText, drifted, serverNow, type EndReason, type Mock, type Sync } from "./mock";
import { checkMockAction, finishMockAction, type MockAnswer } from "./mock-actions";
import type { useFullscreen } from "./useFullscreen";

/** Seconds to come back to full screen. */
const GRACE = 10;
const LAST_MINUTES = 5;
const OFFLINE: MockAnswer = { ok: false, message: "no connection to papawiz. check your internet, then try again." };

type Props = {
  name: string;
  session: string;
  mock: Mock;
  full: ReturnType<typeof useFullscreen>;
  signInHref: string;
  onEnd: (ended: Mock) => void;
  /** The one tool that stays: annotate. */
  children?: ReactNode;
};

/**
 * The bar while a mock runs: the paper's name, the time left, annotate and "finish", nothing else. The server keeps the start time, so
 * a refresh, a sleeping laptop or a wrong clock changes nothing: this only shows the time, and the server has the last word.
 */
export function MockRun({ name, session, mock, full, signInHref, onEnd, children }: Props) {
  const sync = useRef<Sync | null>(null);
  /** When we last asked the server for its time, if it answered, and if that is still to come. */
  const asked = useRef({ at: -Infinity, ok: false, waiting: false });
  const busy = useRef(false);
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((mock.end - mock.now) / 1000)));
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<{ reason: EndReason; message: string; signIn?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const lost = full.can && !full.real;

  const msLeft = () => mock.end - serverNow(sync.current!, Date.now(), performance.now());

  /** Asks the server for the time. True: it answered and the mock still runs. */
  async function check(): Promise<boolean> {
    asked.current = { at: performance.now(), ok: false, waiting: true };
    const answer = await checkMockAction(mock.id).catch(() => OFFLINE);
    asked.current.waiting = false;
    if (!answer.ok) return false;
    if (answer.mock.ended) {
      onEnd(answer.mock); // finished in another tab
      return false;
    }
    sync.current = { server: answer.mock.now, date: Date.now(), perf: performance.now() };
    asked.current.ok = true;
    return true;
  }

  async function end(reason: EndReason) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    // our own clock says it is over: make sure before it ends for good
    const early = reason === "time_up" && (await check()) && msLeft() > 0;
    if (early) setFailed(null); // and it isn't: that was this device's clock
    else {
      const answer = await finishMockAction({ id: mock.id, reason }).catch(() => OFFLINE);
      if (answer.ok) return onEnd(answer.mock);
      setFailed({ reason, message: answer.message, signIn: answer.signIn });
    }
    busy.current = false;
    setSaving(false);
  }

  const tick = useEffectEvent(() => {
    sync.current ??= { server: mock.now, date: Date.now(), perf: performance.now() };
    const wrong = !asked.current.ok || drifted(sync.current, Date.now(), performance.now());
    // one question at a time: they wait in line behind one that hangs, and "finish" would wait behind all of them
    if (wrong && !asked.current.waiting && performance.now() - asked.current.at > 5000) void check();
    const ms = msLeft();
    setLeft(Math.max(0, Math.ceil(ms / 1000)));
    if (ms <= 0 && !failed) void end("time_up");
  });
  useEffect(() => {
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, []);

  const minutes = Math.ceil(left / 60);
  const short = left <= LAST_MINUTES * 60;
  return (
    <div className="@container relative z-30 shrink-0 border-b border-white/10 bg-black">
      <div className="flex h-16 items-center gap-3 px-3 @max-[380px]:gap-2 sm:px-4">
        <h1 className="min-w-0 flex-1 truncate font-sans text-[15px] font-semibold leading-5 tracking-normal text-white">
          {name}<span className="font-normal text-white/60 @max-[640px]:sr-only"> · {session.toLowerCase()}</span>
        </h1>
        <p role="timer" aria-label="time left" className={cn("shrink-0 whitespace-nowrap font-mono text-xl font-semibold tabular-nums", short ? "text-c1" : "text-white")}>
          {clockText(left)}<span className="ml-2 font-sans text-xs font-medium tracking-normal text-white/60 @max-[640px]:sr-only">left</span>
        </p>
        {children}
        <Button variant="secondary" onClick={() => setAsking(true)} className="@max-[380px]:px-3">finish</Button>
        {/* the clock itself is silent for screen readers; this speaks up near the end */}
        <p aria-live="polite" className="sr-only">{short && left > 0 ? (minutes === 1 ? "one minute left" : `${minutes} minutes left`) : ""}</p>
      </div>

      <Dialog open={asking && !lost && !failed} onClose={() => setAsking(false)} labelledBy="finish-title">
        <DialogTitle id="finish-title" sub={<>you still have <b className="font-mono font-semibold text-white tabular-nums">{clockText(left)}</b>. you can&apos;t come back after this.</>}>finish now?</DialogTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="white" disabled={saving} onClick={() => end("finished")}>{saving ? "saving…" : "yes, i'm done"}</Button>
          <Button variant="secondary" onClick={() => setAsking(false)}>keep going</Button>
        </div>
      </Dialog>

      <Dialog open={lost && !failed} labelledBy="lost-title">
        <Countdown onZero={() => end("left_fullscreen")} />
        <div className="flex flex-wrap gap-2">
          <Button autoFocus onClick={full.enter}>go back</Button>
          <Button variant="ghost" disabled={saving} onClick={() => end("left_fullscreen")}>end the mock</Button>
        </div>
      </Dialog>

      <Dialog open={failed !== null} labelledBy="failed-title">
        <DialogTitle id="failed-title" sub={failed?.message}>{failed?.reason === "time_up" ? "time's up. pens down." : "couldn't end it yet"}</DialogTitle>
        <div className="flex flex-wrap gap-2">
          {failed?.signIn ? <Link href={signInHref} className={buttonClass("white")}>sign in</Link> : <Button variant="white" disabled={saving} onClick={() => end(failed!.reason)}>{saving ? "saving…" : "try again"}</Button>}
          {failed?.reason === "finished" && !failed.signIn ? <Button variant="secondary" onClick={() => { setFailed(null); setAsking(false); }}>keep going</Button> : null}
        </div>
      </Dialog>
    </div>
  );
}

function Countdown({ onZero }: { onZero: () => void }) {
  const [left, setLeft] = useState(GRACE);
  const zero = useEffectEvent(onZero);
  useEffect(() => {
    const until = performance.now() + GRACE * 1000;
    const timer = setInterval(() => {
      const s = Math.max(0, Math.ceil((until - performance.now()) / 1000));
      setLeft(s);
      if (s > 0) return;
      clearInterval(timer);
      zero();
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <DialogTitle id="lost-title" sub="your mock ends when this hits 0. the timer is still running.">you left full screen</DialogTitle>
      <p aria-hidden="true" className="font-mono text-7xl font-semibold tabular-nums text-c1">{left}</p>
      <p role="status" className="sr-only">10 seconds to go back to full screen</p>
    </>
  );
}
