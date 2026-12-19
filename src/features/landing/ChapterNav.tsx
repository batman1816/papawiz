"use client";

import { useEffect, useState } from "react";
import { CHAPTERS } from "./chapters";
import { ScrollTrigger } from "@/lib/gsap";

/** Top bar: wordmark, numbered chapter nav (report-style), copy-link button. */
export function ChapterNav() {
  const [active, setActive] = useState<string>("intro");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const triggers = ["intro", ...CHAPTERS.map((c) => c.id)].map((id) =>
      ScrollTrigger.create({
        trigger: `#${id}`,
        start: "top 45%",
        end: "bottom 45%",
        onToggle: (self) => self.isActive && setActive(id),
      }),
    );
    return () => triggers.forEach((t) => t.kill());
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href.split("#")[0] ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard can be blocked; nothing to do */
    }
  }

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/5 bg-black/70 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-4 px-4 md:h-[76px] md:px-6">
        <a href="#intro" className="shrink-0 font-[family-name:var(--font-display)] text-xl font-extrabold tracking-[-0.06em] md:text-2xl">
          papawiz<span className="text-[var(--color-c6)]">.</span>
        </a>

        <nav aria-label="Chapters" className="mx-auto min-w-0 overflow-x-auto [scrollbar-width:none]">
          <ol className="flex items-start gap-1 md:gap-3">
            <li className="hidden sm:block">
              <a
                href="#intro"
                aria-current={active === "intro" ? "true" : undefined}
                className="group flex w-14 flex-col items-center gap-1 rounded-lg px-1 py-1 md:w-[74px]"
              >
                <img src="/stickers/wave.png" alt="" width={30} height={30} className="h-6 w-6 transition-transform group-hover:-rotate-12 md:h-[30px] md:w-[30px]" />
                <span className={`label hidden text-[9px] md:block ${active === "intro" ? "text-white" : "text-white/50"}`}>intro</span>
              </a>
            </li>
            {CHAPTERS.map((c) => {
              const on = active === c.id;
              return (
                <li key={c.id}>
                  <a
                    href={`#${c.id}`}
                    aria-current={on ? "true" : undefined}
                    className="group flex w-9 flex-col items-center gap-1 rounded-lg px-0.5 py-1 sm:w-12 md:w-[84px]"
                  >
                    <span
                      className="font-[family-name:var(--font-display)] text-2xl font-extrabold leading-none transition-transform duration-200 group-hover:-translate-y-0.5 md:text-[30px]"
                      style={{ color: c.color, textShadow: on ? `0 0 18px ${c.color}` : "none" }}
                    >
                      {c.n}
                    </span>
                    <span className={`label hidden text-center text-[9px] leading-tight md:block ${on ? "text-white" : "text-white/50"}`}>
                      {c.label}
                    </span>
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>

        <button
          type="button"
          onClick={copyLink}
          className="label hidden shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-white/80 transition-colors hover:bg-white/10 sm:flex"
        >
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
          <span aria-live="polite">{copied ? "copied ✓" : "copy link"}</span>
        </button>
      </div>
    </header>
  );
}
