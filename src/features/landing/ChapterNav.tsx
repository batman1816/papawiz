"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CHAPTERS } from "./chapters";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

const IDS = ["intro", ...CHAPTERS.map((c) => c.id)];

/** Top bar: wordmark, numbered chapter nav (report-style) with per-chapter progress, copy-link button. */
export function ChapterNav() {
  const [active, setActive] = useState<string>("intro");
  const [copied, setCopied] = useState(false);
  const header = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const mobileFill = useRef<HTMLSpanElement>(null);
  const fills = useRef(new Map<string, HTMLSpanElement>());
  const triggers = useRef(new Map<string, ScrollTrigger>());
  const activeRef = useRef("intro");

  const chapter = CHAPTERS.find((c) => c.id === active);

  // One trigger per section: which one is active, and how far through it you are.
  // Progress is written straight to the DOM so scrolling never re-renders React.
  useEffect(() => {
    const paint = (id: string, p: number) => {
      const el = fills.current.get(id);
      if (el) el.style.transform = `scaleX(${p})`;
      if (id === activeRef.current && mobileFill.current) mobileFill.current.style.transform = `scaleX(${p})`;
    };
    const made = IDS.map((id) => {
      const st = ScrollTrigger.create({
        trigger: `#${id}`,
        start: "top 45%",
        end: "bottom 45%",
        onToggle: (self) => {
          if (!self.isActive) return;
          activeRef.current = id;
          setActive(id);
          paint(id, self.progress);
        },
        onUpdate: (self) => paint(id, self.progress),
        onRefresh: (self) => paint(id, self.progress),
      });
      triggers.current.set(id, st);
      return st;
    });
    return () => {
      made.forEach((t) => t.kill());
      triggers.current.clear();
    };
  }, []);

  // Slide the highlight pill under the active item (CSS transition does the motion).
  useLayoutEffect(() => {
    const place = () => {
      const item = list.current?.querySelector<HTMLElement>(`[data-nav="${active}"]`);
      const p = pill.current;
      if (!p) return;
      if (!item || item.offsetWidth === 0) {
        p.style.opacity = "0";
        return;
      }
      p.style.opacity = "1";
      p.style.width = `${item.offsetWidth}px`;
      p.style.transform = `translateX(${item.offsetLeft}px)`;
    };
    place();
    const st = triggers.current.get(active);
    if (st && mobileFill.current) mobileFill.current.style.transform = `scaleX(${st.progress})`;
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [active]);

  // Mobile: the active chapter's name flips in under the bar.
  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap.fromTo(".nav-now", { yPercent: 110, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.45, ease: "back.out(2)" });
    },
    { dependencies: [active], scope: header },
  );

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href.split("#")[0] ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard can be blocked; nothing to do */
    }
  }

  const tint = chapter?.color ?? "#ffffff";

  return (
    <header ref={header} className="fixed inset-x-0 top-0 z-50 border-b border-white/5 bg-black/70 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-4 px-4 md:h-[76px] md:px-6">
        <a href="#intro" className="shrink-0 font-[family-name:var(--font-display)] text-xl font-extrabold tracking-[-0.06em] md:text-2xl">
          papawiz<span className="text-[var(--color-c6)]">.</span>
        </a>

        <nav aria-label="Chapters" className="mx-auto min-w-0 overflow-x-auto [scrollbar-width:none]">
          <ol ref={list} className="relative flex items-start gap-1 md:gap-2">
            <span
              ref={pill}
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 h-full rounded-xl border opacity-0 transition-[transform,width,background-color,border-color,opacity] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
              style={{
                background: `color-mix(in srgb, ${tint} 14%, transparent)`,
                borderColor: `color-mix(in srgb, ${tint} 45%, transparent)`,
              }}
            />
            <li className="hidden sm:block" data-nav="intro">
              <a
                href="#intro"
                aria-current={active === "intro" ? "location" : undefined}
                className="group relative flex w-14 flex-col items-center gap-[3px] rounded-xl px-1 py-1 transition-colors hover:bg-white/5 focus-visible:bg-white/10 md:w-[74px]"
                style={{ outlineColor: "#fff" }}
              >
                <img src="/stickers/wave.png" alt="" width={30} height={30} className="h-6 w-6 transition-transform group-hover:-rotate-12 md:h-[30px] md:w-[30px]" />
                <span className={`label hidden text-[9px] md:block ${active === "intro" ? "text-white" : "text-white/50"}`}>intro</span>
                <ProgressTrack color="#fff" fillRef={(el) => setFill(fills.current, "intro", el)} />
              </a>
            </li>
            {CHAPTERS.map((c) => {
              const on = active === c.id;
              return (
                <li key={c.id} data-nav={c.id}>
                  <a
                    href={`#${c.id}`}
                    aria-current={on ? "location" : undefined}
                    className="group relative flex w-9 flex-col items-center gap-[3px] rounded-xl px-0.5 py-1 transition-colors hover:bg-white/5 focus-visible:bg-white/10 sm:w-12 md:w-[84px]"
                    style={{ outlineColor: c.color }}
                  >
                    <span
                      className={`font-[family-name:var(--font-display)] text-2xl font-extrabold leading-none transition-transform duration-300 group-hover:-translate-y-0.5 group-focus-visible:-translate-y-0.5 md:text-[30px] ${on ? "scale-110" : "scale-100"}`}
                      style={{ color: c.color, textShadow: on ? `0 0 18px ${c.color}` : "none" }}
                    >
                      {c.n}
                    </span>
                    <span className={`label hidden text-center text-[9px] leading-tight md:block ${on ? "text-white" : "text-white/50"}`}>
                      {c.label}
                    </span>
                    <ProgressTrack color={c.color} fillRef={(el) => setFill(fills.current, c.id, el)} />
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>

        <button
          type="button"
          onClick={copyLink}
          className="label hidden shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-white/80 transition-colors hover:bg-white/10 focus-visible:bg-white/10 sm:flex"
        >
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
          <span aria-live="polite">{copied ? "copied ✓" : "copy link"}</span>
        </button>
      </div>

      {/* Mobile only: the chapter labels don't fit up top, so the active one shows here. */}
      <div
        aria-hidden="true"
        className={`relative overflow-hidden border-t border-white/5 transition-[height] duration-300 md:hidden ${chapter ? "h-8" : "h-0 border-t-0"}`}
      >
        <div className="label flex h-8 items-center justify-between px-4">
          <span className="nav-now block" style={{ color: tint }}>
            {chapter ? `chapter ${chapter.n} · ${chapter.label}` : ""}
          </span>
          <span className="text-white/40 tabular-nums">{chapter ? `${chapter.n} / ${CHAPTERS.length}` : ""}</span>
        </div>
        <span
          ref={mobileFill}
          className="absolute bottom-0 left-0 h-[2px] w-full origin-left"
          style={{ background: tint, transform: "scaleX(0)" }}
        />
      </div>
    </header>
  );
}

function setFill(map: Map<string, HTMLSpanElement>, id: string, el: HTMLSpanElement | null) {
  if (el) map.set(id, el);
  else map.delete(id);
}

/** Thin bar under a nav item that fills as you read that chapter. */
function ProgressTrack({ color, fillRef }: { color: string; fillRef: (el: HTMLSpanElement | null) => void }) {
  return (
    <span aria-hidden="true" className="block h-[3px] w-6 overflow-hidden rounded-full bg-white/10 md:w-10">
      <span ref={fillRef} className="block h-full w-full origin-left rounded-full" style={{ background: color, transform: "scaleX(0)" }} />
    </span>
  );
}
