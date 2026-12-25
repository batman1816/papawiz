import { CHAPTERS, type Chapter } from "./chapters";

/** "1 / tab chaos" + a big headline. Animated by the chapter's own useGSAP via .ch-* classes. */
export function ChapterHead({ chapter, title, kicker }: { chapter: Chapter; title: React.ReactNode; kicker?: React.ReactNode }) {
  return (
    <div className="relative z-10 mx-auto max-w-6xl px-4 md:px-6">
      <div className="ch-tag flex items-center gap-3">
        <span
          className="font-[family-name:var(--font-display)] text-[64px] font-extrabold leading-none md:text-[96px]"
          style={{ color: chapter.color }}
        >
          {chapter.n}
          <span aria-hidden="true" className="ml-1 align-top text-[0.3em] tracking-normal text-white/30">/{CHAPTERS.length}</span>
        </span>
        <span className="label rounded-full border px-3 py-1" style={{ borderColor: chapter.color, color: chapter.color }}>
          chapter {chapter.n} · {chapter.label}
        </span>
      </div>
      <h2 className="ch-title mega mt-4 text-[clamp(3rem,9vw,8.5rem)] text-white">{title}</h2>
      {kicker ? <p className="ch-kicker mt-6 max-w-2xl text-lg leading-snug text-white/75 md:text-xl">{kicker}</p> : null}
    </div>
  );
}

/** Shared entrance animation for a chapter heading. Call inside a scoped useGSAP. */
export const CHAPTER_HEAD_FROM = { y: 40, autoAlpha: 0, duration: 0.9, stagger: 0.12, ease: "expo.out" } as const;
