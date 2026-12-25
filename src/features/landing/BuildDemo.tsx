"use client";

import { useMemo, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { DEMO_TOPICS, LEVELS, pickDemoPaper, type DemoQ, type Level } from "./demoBank";
import { Section } from "./Section";
import styles from "./landing.module.css";

const SUBJECTS = Object.keys(DEMO_TOPICS) as DemoQ["subject"][];
const LEVEL_NAMES = Object.keys(LEVELS) as Level[];

/** A row of equal buttons where exactly one is on. `note` says what the chosen one does. */
function Choice<T extends string>({ legend, options, value, onChange, emoji, note }: { legend: string; options: T[]; value: T; onChange: (v: T) => void; emoji?: (o: T) => string; note?: string }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] font-semibold text-white/75">{legend}</legend>
      <div className="flex rounded-full bg-white/[0.08] p-1">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={cn("h-11 flex-1 whitespace-nowrap rounded-full text-[15px] font-bold transition-colors", value === o ? "bg-white text-black" : "text-white/80 hover:text-white")}
          >
            {o}
            {emoji ? (
              <span aria-hidden="true" className="max-[359px]:hidden">
                {" "}
                {emoji(o)}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      {note ? (
        <p aria-live="polite" className="mt-2 text-[15px] text-white/65">
          {note}
        </p>
      ) : null}
    </fieldset>
  );
}

/** The product in miniature: change anything on the left and the paper on the right follows. */
export function BuildDemo() {
  const [subject, setSubject] = useState<DemoQ["subject"]>("maths");
  const [topics, setTopics] = useState<string[]>(DEMO_TOPICS.maths);
  const [marks, setMarks] = useState(20);
  const [level, setLevel] = useState<Level>("balanced");
  const [seed, setSeed] = useState(2026);
  const paper = useMemo(() => pickDemoPaper({ subject, topics, marks, level, seed }), [subject, topics, marks, level, seed]);

  function toggleTopic(t: string) {
    setTopics((cur) => (cur.includes(t) ? (cur.length > 1 ? cur.filter((x) => x !== t) : cur) : [...cur, t]));
  }

  return (
    <Section id="try" title="3 taps. 1 paper." intro="This is a demo, so poke it: change anything and the paper changes too. The questions here are samples we wrote ourselves.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <div className="flex flex-col gap-5 rounded-3xl border border-white/12 bg-surface p-5 sm:p-6">
          <Choice
            legend="Subject"
            options={SUBJECTS}
            value={subject}
            onChange={(s) => {
              setSubject(s);
              setTopics(DEMO_TOPICS[s]);
            }}
          />
          <fieldset>
            <legend className="mb-2 text-[15px] font-semibold text-white/75">Topics</legend>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_TOPICS[subject].map((t) => {
                const on = topics.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleTopic(t)}
                    className={cn(
                      "flex h-11 items-center gap-2.5 rounded-xl border px-3 text-[15px] font-semibold transition-colors",
                      on ? "border-c2 bg-c2/12 text-white" : "border-white/20 text-white/70 hover:border-white/50",
                    )}
                  >
                    <span aria-hidden="true" className={cn("grid size-5 shrink-0 place-items-center rounded-md text-[13px] font-extrabold", on ? "bg-c2 text-black" : "border border-white/40")}>
                      {on ? "✓" : ""}
                    </span>
                    {t}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label htmlFor="demo-marks" className="flex justify-between text-[15px] font-semibold text-white/75">
              Total marks <span className="tabular-nums text-white">{marks}</span>
            </label>
            <input
              id="demo-marks"
              type="range"
              min={10}
              max={30}
              step={5}
              value={marks}
              onChange={(e) => setMarks(Number(e.target.value))}
              className="h-11 w-full cursor-pointer accent-c2"
            />
          </div>
          <Choice legend="Difficulty vibe" options={LEVEL_NAMES} value={level} onChange={setLevel} emoji={(l) => LEVELS[l].emoji} note={`${level}: ${LEVELS[level].sub}`} />
          <button
            type="button"
            onClick={() => setSeed((s) => s + 1)}
            className="mt-auto h-12 rounded-full border border-white/25 px-6 font-bold text-white transition-colors hover:bg-white/10"
          >
            <span aria-hidden="true">🎲</span> reroll the questions
          </button>
        </div>

        <div className="flex flex-col rounded-3xl bg-[#fbfaf6] p-5 text-[#111] sm:p-8">
          <div className="flex items-end justify-between gap-4 border-b-2 border-black pb-3">
            <div className="min-w-0">
              <h3 className="text-2xl capitalize leading-tight sm:text-3xl">{subject}</h3>
              <p className="mt-1 text-[15px] text-black/65">{topics.join(", ")}</p>
            </div>
            <p className="shrink-0 text-right font-bold tabular-nums" role="status">
              {paper.total} marks
              <span className="block text-[15px] font-normal text-black/65">
                {paper.questions.length} {paper.questions.length === 1 ? "question" : "questions"}
              </span>
            </p>
          </div>
          <ol className="flex-1">
            {paper.questions.map((q, i) => (
              <li key={`${q.id}-${seed}`} className={cn("grid grid-cols-[1.4rem_1fr_auto] gap-3 border-b border-black/10 py-2.5 leading-snug last:border-0", styles.question)}>
                <span className="font-bold">{i + 1}</span>
                <span>{q.text}</span>
                <span className="font-semibold tabular-nums">[{q.marks}]</span>
              </li>
            ))}
          </ol>
          {paper.total < marks ? (
            <p className="mb-4 rounded-xl bg-black/[0.06] px-4 py-3 text-[15px]">
              Heads up: this demo only had {paper.total} marks that fit. The real one tells you what is missing, and it never makes up questions to fill the gap.
            </p>
          ) : null}
          <div className="flex flex-col gap-3 border-t border-black/15 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[15px] text-black/70">Yours will use real past-paper questions.</p>
            <ButtonLink href="/generate" className="h-12! shrink-0 px-6!">
              make a real paper
            </ButtonLink>
          </div>
        </div>
      </div>
    </Section>
  );
}
