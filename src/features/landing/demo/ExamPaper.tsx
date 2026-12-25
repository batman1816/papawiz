import type { Ref } from "react";
import { paperMinutes, type DemoPaper, type DemoQ, type Subject } from "../demoBank";
import { answerLines, SHEET } from "./paginate";

const LETTERS = "abcdefgh";
/** Teacher's green pen for the mark scheme. Dark enough for AA contrast on the cream sheet. */
const PEN = "#0a6b35";

type Props = {
  paper: DemoPaper;
  pages: DemoQ[][];
  page: number;
  subject: Subject;
  topics: string[];
  showScheme: boolean;
  totalRef: Ref<HTMLSpanElement>;
};

/**
 * A clean A4 exam-page preview. Every page sits in the same grid cell; the
 * current one is on top and the rest peek out behind it like a real stack.
 * All sizes are in em, and the sheet's font-size follows its container width,
 * so the whole page scales like a PDF preview.
 */
export function ExamPaper({ paper, pages, page, subject, topics, showScheme, totalRef }: Props) {
  let n = 0;
  const numbered = pages.map((qs) => qs.map((q) => ({ q, num: ++n })));
  return (
    <div className="@container">
      <div className="paper-stack grid pb-3 pr-3 [perspective:1400px]">
        {numbered.map((qs, i) => {
          const depth = (i - page + pages.length) % pages.length;
          const current = depth === 0;
          const peek = Math.min(depth, 2);
          return (
            <article
              key={i}
              data-page={i}
              data-current={current ? "" : undefined}
              aria-hidden={!current}
              inert={!current}
              aria-label={current ? `sample paper, page ${i + 1} of ${pages.length}` : undefined}
              className={`paper-sheet relative col-start-1 row-start-1 flex aspect-[1/1.4142] flex-col overflow-hidden rounded-[0.6em] bg-[#fbfaf6] px-[2.6em] pb-[1.6em] pt-[2.4em] text-[clamp(10.5px,2.15cqw,15px)] leading-[1.45] text-[#151515] shadow-[0_30px_80px_rgba(0,0,0,0.6)] ${current ? "" : "pointer-events-none"}`}
              style={{
                zIndex: pages.length - depth,
                transform: current ? undefined : `translate(${peek * 6}px, ${peek * 6}px) rotate(${peek * 0.9}deg)`,
                filter: current ? undefined : `brightness(${1 - peek * 0.08})`,
              }}
            >
              <Watermark />
              <div className={`relative flex flex-1 flex-col ${current ? "" : "invisible"}`}>
                {i === 0 ? <PaperHeader paper={paper} subject={subject} topics={topics} totalRef={totalRef} /> : null}
                <ol className="mt-[0.4em]">
                  {qs.map(({ q, num }) => (
                    <Question key={q.id} q={q} num={num} showScheme={showScheme} />
                  ))}
                </ol>
                {i === pages.length - 1 && paper.questions.length === 0 ? (
                  <p className="mt-[2em] text-center text-[0.95em] text-black/55">no questions fit yet: widen the topics or raise the total.</p>
                ) : null}
                <footer className="mt-auto flex items-end justify-between border-t border-black/15 pt-[0.6em] font-[family-name:var(--font-mono)] text-[0.68em] uppercase tracking-[0.08em] text-black/45">
                  <span>
                    page {i + 1} of {pages.length}
                  </span>
                  <span className="font-semibold text-black/70">{i < pages.length - 1 ? "turn over ▸" : "end of questions"}</span>
                </footer>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function Watermark() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
      <span className="whitespace-nowrap font-[family-name:var(--font-display)] text-[4.6em] font-extrabold tracking-[-0.05em] text-black/[0.05] [transform:rotate(-54deg)]">
        made with papawiz
      </span>
    </div>
  );
}

function PaperHeader({ paper, subject, topics, totalRef }: { paper: DemoPaper; subject: Subject; topics: string[]; totalRef: Ref<HTMLSpanElement> }) {
  const minutes = paperMinutes(paper.total);
  return (
    <header className="paper-head" style={{ minHeight: `${SHEET.firstPageHeader - 1}em` }}>
      <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[0.68em] uppercase tracking-[0.1em] text-black/55">
        <span>papawiz · practice paper</span>
        <span>sample questions · not a real exam</span>
      </div>
      <div className="mt-[0.8em] flex items-end justify-between gap-[1em] border-b-[0.18em] border-black pb-[0.7em]">
        <div className="min-w-0">
          <h3 className="font-[family-name:var(--font-display)] text-[2.3em] font-extrabold capitalize leading-none tracking-[-0.04em]">{subject}</h3>
          <p className="mt-[0.35em] truncate text-[1em] text-black/65">{topics.join(" · ")}</p>
        </div>
        <dl className="shrink-0 text-right text-[0.9em] leading-[1.35]">
          <div className="flex justify-end gap-[0.5em]">
            <dt className="text-black/55">time allowed</dt>
            <dd className="w-[5.4em] font-semibold tabular-nums">{minutes} minutes</dd>
          </div>
          <div className="flex items-baseline justify-end gap-[0.5em]">
            <dt className="text-black/55">total marks</dt>
            <dd className="w-[5.4em] font-[family-name:var(--font-display)] text-[1.5em] font-extrabold tabular-nums leading-none">
              <span ref={totalRef}>{paper.total}</span>
            </dd>
          </div>
        </dl>
      </div>
      <div className="mt-[1em] grid grid-cols-[1fr_auto] gap-[0.8em] text-[0.82em]">
        <BoxField label="candidate name" />
        <BoxField label="candidate number" boxes={4} />
      </div>
      <div className="mt-[0.9em] rounded-[0.3em] border border-black/20 px-[0.9em] py-[0.55em] text-[0.8em] leading-[1.45] text-black/75">
        <span className="font-bold text-black">instructions</span> · answer all questions in the spaces provided · show your working · the marks for each part are shown in brackets [ ]
        {paper.shortfall ? (
          <span className="mt-[0.3em] block font-semibold text-[#9a3412]">
            note: you asked for {paper.target} marks; this demo paper has {paper.total}. see why on the left.
          </span>
        ) : null}
      </div>
    </header>
  );
}

function BoxField({ label, boxes }: { label: string; boxes?: number }) {
  return (
    <div className="flex items-end gap-[0.6em]">
      <span className="shrink-0 font-[family-name:var(--font-mono)] text-[0.82em] uppercase tracking-[0.08em] text-black/55">{label}</span>
      {boxes ? (
        <span className="flex">
          {Array.from({ length: boxes }, (_, i) => (
            <span key={i} className="-ml-px h-[1.7em] w-[1.5em] border border-black/45" />
          ))}
        </span>
      ) : (
        <span className="mb-[0.25em] h-px flex-1 bg-black/45" />
      )}
    </div>
  );
}

function Question({ q, num, showScheme }: { q: DemoQ; num: number; showScheme: boolean }) {
  const single = !q.parts;
  return (
    <li className="paper-q relative mt-[1.1em] border-t border-black/10 pt-[0.7em] first:border-0 first:pt-0" data-diff={q.diff}>
      <div className="grid grid-cols-[2em_1fr_auto] items-baseline gap-x-[0.4em]">
        <span className="font-[family-name:var(--font-display)] text-[1.25em] font-extrabold leading-none">{num}</span>
        <div>
          {q.text ? <p>{q.text}</p> : null}
          <p className="mt-[0.15em] font-[family-name:var(--font-mono)] text-[0.62em] uppercase tracking-[0.1em] text-black/40">
            <span className={`mr-[0.5em] inline-block h-[0.75em] w-[0.75em] translate-y-[0.08em] rounded-full ${DIFF_DOT[q.diff]}`} />
            {q.topic} · {q.diff}
          </p>
        </div>
        {single ? <Marks n={q.marks} /> : <span />}
      </div>
      {single ? (
        <div className="pl-[2.4em]">
          <AnswerSpace marks={q.marks} answer={q.answer!} showScheme={showScheme} />
        </div>
      ) : (
        <ol className="pl-[2.4em]">
          {q.parts!.map((p, j) => (
            <li key={j} className="mt-[0.55em]">
              <div className="grid grid-cols-[1.8em_1fr_auto] items-baseline gap-x-[0.3em]">
                <span className="font-semibold">({LETTERS[j]})</span>
                <p>{p.text}</p>
                <Marks n={p.marks} />
              </div>
              <div className="pl-[2.1em]">
                <AnswerSpace marks={p.marks} answer={p.answer} showScheme={showScheme} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

const DIFF_DOT: Record<DemoQ["diff"], string> = { easy: "bg-[var(--color-c2)]", medium: "bg-[var(--color-c1)]", hard: "bg-[var(--color-c3)]" };

function Marks({ n }: { n: number }) {
  return (
    <span className="pl-[0.6em] font-semibold tabular-nums" aria-label={`${n} mark${n === 1 ? "" : "s"}`}>
      [{n}]
    </span>
  );
}

/** Dotted answer lines; with the mark scheme on, the answer is "written" on them in green pen. */
function AnswerSpace({ marks, answer, showScheme }: { marks: number; answer: string; showScheme: boolean }) {
  const lines = answerLines(marks);
  return (
    <div
      className="relative mt-[0.2em]"
      style={{
        minHeight: `${lines * SHEET.answerLine}em`,
        backgroundImage: "radial-gradient(circle at 50% calc(100% - 0.12em), rgb(0 0 0 / 0.42) 0.06em, transparent 0.09em)",
        backgroundSize: `0.42em ${SHEET.answerLine}em`,
      }}
    >
      {showScheme ? (
        <p className="scheme-ans relative pr-[2.2em] italic" style={{ color: PEN, lineHeight: `${SHEET.answerLine}em` }}>
          <span className="mr-[0.5em] rounded-[0.25em] px-[0.35em] py-[0.05em] align-[0.12em] font-[family-name:var(--font-mono)] text-[0.62em] font-semibold not-italic tracking-[0.08em] text-white" style={{ background: PEN }}>
            MS
          </span>
          {answer}
        </p>
      ) : null}
    </div>
  );
}
