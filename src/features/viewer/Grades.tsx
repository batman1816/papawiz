"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { gradeFor, gradeTables, type Boundary } from "./grades";
import { Choices } from "./ToolPanel";

const choice = (b: Boundary) => (b.papers ? b.papers.join(" + ") : "all papers");

/** The official boundaries, and where a mark lands. */
export function Grades({ boundaries, paperKey, thresholds }: { boundaries: Boundary[]; paperKey: string; thresholds: string | null }) {
  const { paper, together, scaled, guide } = gradeTables(boundaries, paperKey);
  const [picked, setPicked] = useState<"paper" | "together">("paper");
  const [set, setSet] = useState(0);
  /** What was typed for each table: a mark for one paper means nothing for all papers together. */
  const [marks, setMarks] = useState<Record<string, string>>({});
  const combined = together[set] ?? together[0];
  const scope = !paper ? "together" : combined ? picked : "paper";
  const b = scope === "paper" ? paper : combined;
  if (!b) {
    return (
      <>
        <p className="font-semibold">no grade boundaries for this paper yet</p>
        <p className="mt-1 text-white/70">{thresholds ? "but we do have the exam board's own list for this session." : "we only show the official ones. no guessing, that's how people get hurt."}</p>
        {thresholds ? <a href={`/past-papers/file/${thresholds}`} target="_blank" className="mt-3 inline-flex h-11 items-center rounded-full bg-white px-4 font-semibold text-black hover:bg-white/85">open the list ↗<span className="sr-only"> (opens in a new tab)</span></a> : null}
      </>
    );
  }
  const id = scope === "paper" ? "paper" : `set-${set}`;
  return (
    <div className="grid gap-4">
      {paper && combined ? (
        <Choices
          name="boundaries" legend="which boundaries" hideLegend value={scope} onChange={setPicked}
          options={[{ value: "paper", text: "this paper" }, { value: "together", text: "all papers together" }]}
        />
      ) : null}
      {scope === "together" && together.length > 1 ? (
        <label className="grid gap-1.5 text-white/70">
          which papers did you sit?
          <select value={set} onChange={(e) => setSet(Number(e.target.value))} className="h-11 w-full rounded-xl border border-line-strong bg-surface-2 px-3 font-mono text-base text-white focus:border-white focus:outline-none focus:ring-4 focus:ring-white/15">
            {together.map((x, i) => <option key={i} value={i}>{choice(x)}</option>)}
          </select>
        </label>
      ) : null}
      <Table
        key={id} b={b} mark={marks[id] ?? ""} onMark={(mark) => setMarks({ ...marks, [id]: mark })}
        title={scope === "paper" ? "for this paper only" : together.length > 1 || !b.papers ? "for all papers together" : `for papers ${choice(b)}`}
        note={scope === "paper"
          ? (guide ? "pearson's guide for one paper. the real grade comes from all your papers together." : null)
          : (scaled ? "the board scales each paper before adding them up, so your raw marks won't add up to this. go paper by paper instead." : null)}
        canType={scope === "paper" || !scaled}
      />
    </div>
  );
}

function Table({ b, mark, onMark, title, note, canType }: { b: Boundary; mark: string; onMark: (mark: string) => void; title: string; note: string | null; canType: boolean }) {
  const combined = b.scope === "combined";
  const typed = canType && /^\d{1,4}$/.test(mark) ? Number(mark) : null;
  const tooHigh = typed !== null && typed > b.max_mark;
  const got = typed === null || tooHigh ? null : gradeFor(b.grades, typed);
  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-white/70">{title}</p>
        <p className="shrink-0 font-mono text-xs text-c1">max mark {b.max_mark}</p>
      </div>
      {note ? <p className="text-white/70">{note}</p> : null}
      <table className="w-full border-separate border-spacing-0">
        <thead className="sr-only"><tr><th>grade</th><th>lowest mark</th><th>percent</th></tr></thead>
        <tbody>
          {b.grades.map((g) => {
            const on = got?.grade === g.grade;
            return (
              <tr key={g.grade} className={cn("*:border-t *:border-white/10 first:*:border-t-0 *:py-1.5", on && "*:bg-white *:text-black")}>
                <th scope="row" className={cn("pl-3 text-left font-display text-base font-extrabold", on && "rounded-l-lg")}>{g.grade}{on ? <span className="sr-only"> (your grade)</span> : null}</th>
                <td className="text-right font-mono tabular-nums">{g.min}</td>
                <td className={cn("w-16 pr-3 text-right font-mono tabular-nums", on ? "rounded-r-lg" : "text-white/60")}>{Math.round((g.min / b.max_mark) * 100)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* stays in view when a short screen has to scroll the table */}
      {canType ? <div className="sticky bottom-0 -mx-4 -mb-4 border-t border-white/10 bg-surface-2 px-4 pb-3 pt-3">
        <label htmlFor="your-mark" className="font-semibold">{combined ? "your marks for all papers, added up" : "your mark"}</label>
        <div className="mt-1.5 flex items-center gap-2 font-mono text-base">
          <input
            id="your-mark" inputMode="numeric" autoComplete="off" maxLength={4} value={mark} onChange={(e) => onMark(e.target.value.replace(/\D/g, ""))} aria-describedby="your-grade" aria-invalid={tooHigh || undefined}
            className="h-11 w-24 rounded-xl border border-line-strong bg-white/[0.04] px-3 text-center text-white focus:border-white focus:outline-none focus:ring-4 focus:ring-white/15 aria-invalid:border-danger"
          />
          <span className="text-white/60">/ {b.max_mark}</span>
        </div>
        <p id="your-grade" role="status" className={cn("mt-2 min-h-5", tooHigh ? "text-danger" : "text-white/85")}>
          {tooHigh ? `the max is ${b.max_mark}. nice try.` : got ? <GradeLine {...got} /> : null}
        </p>
      </div> : null}
    </>
  );
}

export function GradeLine({ grade, next }: ReturnType<typeof gradeFor>) {
  const away = next ? `${next.more} more ${next.more === 1 ? "mark" : "marks"} for ${next.grade}.` : "";
  if (!next) return <><b>{grade}</b>. top grade. go tell your mum.</>;
  if (!grade) return <>under the lowest grade here. {away}</>;
  return <><b>{grade}</b>. {away}{next.more === 1 ? " ouch." : ""}</>;
}
