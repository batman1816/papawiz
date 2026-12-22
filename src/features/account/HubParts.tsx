import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatDate } from "@/features/papers/format";
import { creditsView, type AiCredits, type Tool } from "./tools";

const TONE_TEXT = { c1: "text-c1", c2: "text-c2", c3: "text-c3", c4: "text-c4", c5: "text-c5", c6: "text-c6" } as const;
const TONE_HOVER = {
  c1: "hover:border-c1/60",
  c2: "hover:border-c2/60",
  c3: "hover:border-c3/60",
  c4: "hover:border-c4/60",
  c5: "hover:border-c5/60",
  c6: "hover:border-c6/60",
} as const;

/** One big tool card. The whole card is a real link; free accounts see a premium tag and still land on the tool page. */
export function ToolCard({ tool, locked, className }: { tool: Tool; locked: boolean; className?: string }) {
  return (
    <Link
      href={tool.href}
      className={cn(
        "group relative flex min-h-[220px] flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 sm:p-7",
        TONE_HOVER[tool.tone],
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <span className={cn("label", TONE_TEXT[tool.tone])}>{tool.ai ? "AI tool" : "tool"}</span>
        {locked ? <span className="label rounded-full bg-c4 px-2 py-0.5 text-black">premium</span> : null}
      </div>
      <h3 className="mt-3 max-w-[16ch] pr-12 font-display text-3xl font-extrabold lowercase leading-[0.95] tracking-[-0.045em] sm:text-[34px]">{tool.title}</h3>
      <p className="mt-3 max-w-[34ch] text-[15px] leading-snug text-white/65">{tool.blurb}</p>
      <span className="mt-auto pt-5 text-sm font-semibold text-white group-hover:underline group-hover:underline-offset-4">{tool.cta} →</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/stickers/${tool.sticker}.png`}
        alt=""
        aria-hidden="true"
        width={72}
        height={72}
        className="sticker pointer-events-none absolute right-4 top-4 w-14 rotate-6 transition-transform duration-200 group-hover:rotate-12 sm:w-[72px]"
      />
    </Link>
  );
}

/** Used / left this month, plus the whole site's allowance for today. */
export function CreditsCard({ credits, entitled }: { credits: AiCredits | null; entitled: boolean }) {
  const v = creditsView(credits, entitled);
  return (
    <section aria-labelledby="credits-title" className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 sm:p-7">
      <p className="label text-c6">AI credits</p>
      <h2 id="credits-title" className="mt-2 font-display text-4xl font-extrabold lowercase tracking-[-0.05em]">
        {v.headline}
      </h2>
      {v.percentUsed !== null && v.limit !== null ? (
        <>
          <div
            role="meter"
            aria-label="AI credits used this month"
            aria-valuemin={0}
            aria-valuemax={v.limit}
            aria-valuenow={v.used}
            aria-valuetext={`${v.used} of ${v.limit} used`}
            className="mt-4 h-3 overflow-hidden rounded-full bg-white/10"
          >
            <div className="h-full rounded-full bg-c6" style={{ width: `${Math.max(v.percentUsed, v.used > 0 ? 3 : 0)}%` }} />
          </div>
          <p className="mt-2 text-sm text-white/70">
            <span className="font-semibold text-white">{v.used}</span> used of {v.limit} this month. they reset on the 1st.
          </p>
        </>
      ) : entitled ? (
        <p className="mt-2 text-sm text-white/70">{v.used} used this month.</p>
      ) : (
        <p className="mt-2 text-sm text-white/70">premium gets 200 AI credits every month: 1 per worked solution, 1 per new AI question, 3 per checked paper.</p>
      )}
      {v.today ? <p className="mt-3 rounded-2xl bg-white/[0.05] px-3.5 py-2.5 text-[13px] text-white/70">{v.today}. the free AI is shared by everyone, so it has a daily limit.</p> : null}
      {!entitled ? (
        <div className="mt-4">
          <ButtonLink href="/pricing" size="sm">
            see premium →
          </ButtonLink>
        </div>
      ) : null}
    </section>
  );
}

export type LatestPaper = { id: string; title: string; total_marks: number; created_at: string };

/** The 3 newest papers, each with open / solve / download. */
export function LatestPapers({ papers }: { papers: LatestPaper[] }) {
  if (papers.length === 0) return null;
  return (
    <section aria-labelledby="latest-title" className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="latest-title" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          latest papers
        </h2>
        <Link href="/papers" className="text-sm text-c6 underline underline-offset-4">
          see all
        </Link>
      </div>
      <ul className="mt-4 divide-y divide-white/10">
        {papers.map((p) => (
          <li key={p.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <p className="truncate font-semibold">{p.title}</p>
              <p className="text-sm text-white/55">
                {p.total_marks} marks · {formatDate(p.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={`/papers/${p.id}`} size="sm">
                open
              </ButtonLink>
              <ButtonLink href={`/solve?paper=${p.id}`} variant="secondary" size="sm" aria-label={`solve ${p.title} with AI`}>
                solve
              </ButtonLink>
              <a
                href={`/papers/${p.id}/pdf?copy=student&download=1`}
                className="inline-flex h-9 items-center justify-center rounded-full border border-line-strong bg-white/[0.04] px-4 text-[13px] font-semibold text-ink transition-colors hover:bg-white/10"
                aria-label={`download ${p.title} as a PDF`}
              >
                download
              </a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
