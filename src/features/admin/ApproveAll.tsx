"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { needsTypedNumber, reasonWords, typedNumberMatches, type ReviewFilter } from "@/features/reports/review";
import { bulkReviewAction } from "./actions";
import { ActionForm } from "./ActionForm";

type Props = {
  filter: ReviewFilter;
  /** Questions waiting under this filter, and how many of them can be approved (licence cleared + a picture). */
  total: number;
  approvable: number;
  /** Why they were flagged: how many of them carry each flag. */
  reasons: { reason: string; n: number }[];
  /** "mathematics · 0580 May/June 2023 paper 4/2": what the filter means, in words. */
  description: string;
  /** True when a single paper is picked: the buttons say "this paper". */
  wholePaper: boolean;
};

/**
 * "Accept all" for the current filter only. It says how many, says why they were flagged, and past 100 asks for the
 * number to be typed, because one click once let 2,240 doubtful questions through.
 */
export function ApproveAll({ filter, total, approvable, reasons, description, wholePaper }: Props) {
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [typed, setTyped] = useState("");
  if (total === 0) return null;

  const count = mode === "reject" ? total : approvable;
  const typeIt = mode !== null && needsTypedNumber(count);
  const ready = mode !== null && count > 0 && (!typeIt || typedNumberMatches(typed, count));
  const what = wholePaper ? "this paper" : "this filter";
  const skipped = total - approvable;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={approvable === 0}
          onClick={() => {
            setMode("approve");
            setTyped("");
          }}
          className="rounded-full bg-c2 px-5 py-2.5 text-sm font-semibold text-black transition-transform hover:-translate-y-0.5 disabled:opacity-40"
        >
          {wholePaper ? "approve this paper" : "accept all in this filter"} · {approvable}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("reject");
            setTyped("");
          }}
          className="rounded-full border border-white/25 px-5 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/10"
        >
          {wholePaper ? "reject this paper" : "reject all in this filter"} · {total}
        </button>
        <p className="text-[13px] text-white/50">{description}</p>
      </div>

      {mode ? (
        <ActionForm action={bulkReviewAction} className="flex flex-wrap items-end gap-3 rounded-2xl border border-white/15 p-4">
          <input type="hidden" name="action" value={mode} />
          <input type="hidden" name="expected" value={count} />
          <input type="hidden" name="label" value={`${mode === "approve" ? "approve" : "reject"}: ${description}`.slice(0, 300)} />
          {filter.board ? <input type="hidden" name="board" value={filter.board} /> : null}
          {filter.subject ? <input type="hidden" name="subject" value={filter.subject} /> : null}
          {filter.paper ? <input type="hidden" name="paper" value={filter.paper} /> : null}
          {filter.reason ? <input type="hidden" name="reason" value={filter.reason} /> : null}

          <div className="basis-full space-y-2 text-sm text-white/80">
            <p className="font-semibold text-white">
              {mode === "approve" ? "approve" : "reject"} {count.toLocaleString("en-GB")} question{count === 1 ? "" : "s"} in {what}?
            </p>
            <p>{description}.</p>
            {mode === "approve" ? (
              <p>
                {skipped > 0
                  ? `${skipped.toLocaleString("en-GB")} more in ${what} stay in the queue: their licence isn't cleared or they have no picture. `
                  : ""}
                approved questions go straight into students&apos; papers. you can undo this batch afterwards.
              </p>
            ) : (
              <p>rejected questions leave the queue and never reach a paper. you can undo this batch afterwards.</p>
            )}
            <div>
              <p className="label text-white/45">why they were flagged</p>
              {reasons.length === 0 ? (
                <p className="mt-1 text-white/60">no reason recorded for any of them.</p>
              ) : (
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {reasons.map((r) => (
                    <li key={r.reason} className="rounded-full border border-white/15 px-2.5 py-1 text-[13px]">
                      {reasonWords(r.reason)} · {r.n.toLocaleString("en-GB")}
                    </li>
                  ))}
                </ul>
              )}
              {mode === "approve" && !wholePaper && !filter.reason && !filter.paper ? (
                <p className="mt-2 text-warn">
                  heads up: this isn&apos;t narrowed by paper or flag. look at a paper first, then approve it.
                </p>
              ) : null}
            </div>
          </div>

          {typeIt ? (
            <div>
              <label htmlFor="bulk-typed" className="label mb-1 block text-white/60">
                that&apos;s a lot. type {count.toLocaleString("en-GB")} to confirm
              </label>
              <input
                id="bulk-typed"
                name="typed"
                inputMode="numeric"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-invalid={typed !== "" && !ready}
                className="h-11 w-40 rounded-xl border border-white/20 bg-white/[0.04] px-3.5 text-center text-lg tabular-nums text-white focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15"
              />
            </div>
          ) : null}
          <SubmitButton pendingLabel={mode === "approve" ? "approving…" : "rejecting…"} disabled={!ready} variant={mode === "approve" ? "primary" : "danger"}>
            yes, {mode} {count.toLocaleString("en-GB")}
          </SubmitButton>
          <button type="button" onClick={() => setMode(null)} className="rounded-full px-4 py-2 text-sm text-white/70 hover:bg-white/5">
            cancel
          </button>
        </ActionForm>
      ) : null}
    </div>
  );
}
