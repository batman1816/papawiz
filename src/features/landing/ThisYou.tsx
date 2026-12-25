import { cn } from "@/lib/cn";
import { WRAP } from "./Section";
import { Sticker } from "./Sticker";

/** The study-season browser, as everyone knows it. A joke, not real data. Phones show the first seven. */
const TABS: { icon: string; name: string; tilt: string }[] = [
  { icon: "📄", name: "mark scheme FINAL (2).pdf", tilt: "-rotate-2" },
  { icon: "🔎", name: "is integration on paper 2??", tilt: "rotate-3" },
  { icon: "🎧", name: "lofi beats to cram to", tilt: "-rotate-1" },
  { icon: "🔎", name: "which syllabus year am i??", tilt: "rotate-1" },
  { icon: "📄", name: "maths_p4_2023_qp.pdf", tilt: "-rotate-3" },
  { icon: "📄", name: "notes_REAL_final.pdf", tilt: "rotate-2" },
  { icon: "⏱️", name: "timer: 1h 30m", tilt: "-rotate-2" },
  { icon: "📝", name: "topic list v3.docx", tilt: "rotate-2" },
  { icon: "📊", name: "grade boundaries 2022", tilt: "-rotate-1" },
  { icon: "📄", name: "physics_ms_nov.pdf", tilt: "rotate-3" },
  { icon: "🗂️", name: "past papers by year…", tilt: "-rotate-2" },
  { icon: "📄", name: "examiner report.pdf", tilt: "rotate-1" },
];
const ON_PHONES = 7;
const tab = "flex items-center gap-2 rounded-xl border border-white/20 bg-[#161616] px-3 py-2 text-[14px] text-white/85 shadow-paper transition-transform hover:rotate-0 sm:text-[15px]";

/** One small joke block: the messy tabs, then the one tab that replaces them. Nothing moves by itself. */
export function ThisYou() {
  return (
    <section id="this-you" aria-labelledby="this-you-title" className={`${WRAP} grid items-center gap-x-12 gap-y-6 py-10 lg:grid-cols-[auto_minmax(0,1fr)]`}>
      <div className="relative w-fit pr-24 sm:pr-32">
        <p className="label text-c1">this you?</p>
        <h2 id="this-you-title" className="mega mt-3 pb-[0.08em] text-[clamp(2.75rem,5.4vw,5rem)] leading-[0.88] text-white">
          {TABS.length} tabs. <br />0 papers.
        </h2>
        <Sticker name="melting" size={96} rotate={10} className="right-0 top-3 w-[72px]! sm:w-[96px]!" />
      </div>
      <div>
        <ul aria-label="a messy set of study tabs" className="flex flex-wrap gap-x-1.5 gap-y-2">
          {TABS.map((t, i) => (
            <li key={t.name} className={cn(tab, t.tilt, i >= ON_PHONES && "max-sm:hidden")}>
              <span aria-hidden="true">{t.icon}</span>
              {t.name}
              <span aria-hidden="true" className="text-white/35">
                ×
              </span>
            </li>
          ))}
          <li className="self-center px-2 text-[14px] text-white/60 sm:hidden">+{TABS.length - ON_PHONES} more you forgot about</li>
        </ul>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="rounded-xl border-2 border-c1 bg-[#111] px-4 py-2.5 text-[16px] font-semibold sm:text-lg">
            <span aria-hidden="true">✨</span> papawiz: 1 tab. full paper. mark scheme included.
          </p>
          <p className="label text-c1">now it&apos;s one tab ✓</p>
        </div>
      </div>
    </section>
  );
}
