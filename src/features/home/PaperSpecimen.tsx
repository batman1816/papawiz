function V({ children }: { children: React.ReactNode }) {
  return <span className="font-serif text-[1.08em] italic">{children}</span>;
}

function AnswerLine() {
  return <div className="mt-2 h-4 border-b border-dotted border-line-strong" />;
}

function Marks({ n }: { n: number }) {
  return <span className="tabular shrink-0 text-[11.5px] text-ink-2">[{n}]</span>;
}

/** A sample first page of a generated paper, drawn in HTML. */
export function PaperSpecimen() {
  return (
    <figure className="relative mx-auto w-full max-w-[452px]">
      <div
        aria-hidden="true"
        className="absolute inset-0 translate-x-3 translate-y-3 rotate-[1.4deg] rounded-[2px] border border-line bg-white"
      />
      <div className="relative rounded-[2px] border border-line bg-white px-7 pb-7 pt-6 shadow-paper sm:px-9">
        <div className="flex items-start justify-between gap-4 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted">
          <span>PapaWiz practice paper</span>
          <span>0580 · Extended</span>
        </div>
        <p className="mt-5 font-serif text-[27px] leading-none tracking-[-0.01em]">Mathematics</p>
        <p className="mt-2 text-[12px] text-muted">Algebra · Probability · Mensuration</p>

        <div className="mt-5 flex justify-between border-y border-ink/70 py-1.5 text-[11px] text-ink-2">
          <span>1 hour 30 minutes</span>
          <span className="tabular">Total: 70 marks</span>
        </div>

        <div className="mt-4 grid grid-cols-[1fr_auto] gap-5 text-[9.5px] uppercase tracking-[0.08em] text-muted">
          <div>
            Candidate name
            <div className="mt-2 h-4 border-b border-line-strong" />
          </div>
          <div>
            Candidate no.
            <div className="mt-1.5 flex gap-1">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="size-[18px] border border-line-strong" />
              ))}
            </div>
          </div>
        </div>

        <ol className="mt-6 space-y-5 text-[12.5px] leading-relaxed text-ink">
          <li className="grid grid-cols-[16px_1fr] gap-x-2.5">
            <span className="font-semibold">1</span>
            <div>
              <div className="flex justify-between gap-3">
                <p>
                  <span className="mr-2 text-ink-2">(a)</span>Factorise completely 6<V>x</V>² − 15<V>x</V>.
                </p>
                <Marks n={2} />
              </div>
              <AnswerLine />
              <div className="mt-3 flex justify-between gap-3">
                <p>
                  <span className="mr-2 text-ink-2">(b)</span>Solve 3(2<V>y</V> − 1) = 4<V>y</V> + 9.
                </p>
                <Marks n={2} />
              </div>
              <AnswerLine />
            </div>
          </li>
          <li className="grid grid-cols-[16px_1fr] gap-x-2.5">
            <span className="font-semibold">2</span>
            <div>
              <div className="flex justify-between gap-3">
                <p>
                  The probability that a bus is late on any day is 0.3. Find the probability that it is late on
                  exactly one of two days.
                </p>
                <Marks n={3} />
              </div>
              <AnswerLine />
            </div>
          </li>
          <li className="grid grid-cols-[16px_1fr] gap-x-2.5">
            <span className="font-semibold">3</span>
            <div className="flex justify-between gap-3">
              <p>A cylinder has radius 4 cm and height 9 cm. Calculate its volume.</p>
              <Marks n={2} />
            </div>
          </li>
        </ol>

        <div className="mt-7 flex justify-between font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
          <span>Example page</span>
          <span>Page 1 of 12</span>
        </div>
      </div>
      <figcaption className="sr-only">
        An example first page of a PapaWiz paper, with candidate boxes, numbered questions and marks.
      </figcaption>
    </figure>
  );
}
