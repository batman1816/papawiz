"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { Sticker } from "./Sticker";

export function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        // Each word rises out of its own mask with a little tilt. The silver gradient lives on
        // the word itself, so it survives the transform (splitting into letters would break it).
        tl.from(".hero-eyebrow", { y: 14, autoAlpha: 0, duration: 0.6 }, 0)
          .from(".hero-word", { yPercent: 115, rotate: 7, transformOrigin: "0% 100%", duration: 1.25, stagger: 0.14 }, 0.1)
          // Stickers slap onto the page: pop past full size, then settle.
          .from(".hero-sticker [data-sticker]", { scale: 0, rotate: () => gsap.utils.random(-50, 50), duration: 0.85, stagger: 0.09, ease: "back.out(3)" }, 0.55)
          .from(".hero-sub > *", { y: 22, autoAlpha: 0, duration: 0.8, stagger: 0.09 }, 0.75)
          .from(".hero-foot-wrap", { autoAlpha: 0, duration: 0.8 }, 1.1);

        // The scroll cue's arrow keeps nudging down until you take the hint.
        gsap.to(".hero-cue-arrow", { y: 5, duration: 0.7, ease: "sine.inOut", yoyo: true, repeat: -1 });

        // Words drift apart as you scroll away; the cue and footer fade out early.
        const away = { trigger: root.current, start: "top top", end: "bottom top", scrub: true } as const;
        gsap.to(".hero-line-1", { xPercent: -7, ease: "none", scrollTrigger: away });
        gsap.to(".hero-line-2", { xPercent: 7, ease: "none", scrollTrigger: away });
        gsap.fromTo(
          ".hero-cue, .hero-foot",
          { autoAlpha: 1 },
          { autoAlpha: 0, ease: "none", scrollTrigger: { trigger: root.current, start: "top top", end: "18% top", scrub: true } },
        );
      });

      // Pointer parallax: sticker layers lean toward the cursor, nearer layers move more.
      // Desktop with a real mouse only, never for reduced-motion visitors.
      mm.add("(prefers-reduced-motion: no-preference) and (min-width: 768px) and (pointer: fine)", () => {
        const section = root.current;
        if (!section) return;
        const layers = gsap.utils.toArray<HTMLElement>(".hero-depth").map((el) => ({
          depth: Number(el.dataset.depth ?? 1),
          x: gsap.quickTo(el, "x", { duration: 0.9, ease: "power3.out" }),
          y: gsap.quickTo(el, "y", { duration: 0.9, ease: "power3.out" }),
        }));
        const onMove = (e: PointerEvent) => {
          const r = section.getBoundingClientRect();
          const nx = (e.clientX - r.left) / r.width - 0.5;
          const ny = (e.clientY - r.top) / r.height - 0.5;
          layers.forEach((l) => {
            l.x(nx * 40 * l.depth);
            l.y(ny * 30 * l.depth);
          });
        };
        const onLeave = () => layers.forEach((l) => (l.x(0), l.y(0)));
        section.addEventListener("pointermove", onMove);
        section.addEventListener("pointerleave", onLeave);
        return () => {
          section.removeEventListener("pointermove", onMove);
          section.removeEventListener("pointerleave", onLeave);
        };
      });
    },
    { scope: root },
  );

  return (
    <section id="intro" ref={root} className="relative flex min-h-[100svh] flex-col items-center justify-center overflow-hidden px-4 pt-24 pb-20">
      <p className="hero-eyebrow label mb-24 flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-white/70 md:mb-6">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--color-c6)] shadow-[0_0_10px_var(--color-c6)]" />
        exam szn survival guide · 6 chapters
      </p>

      {/* Title and its stickers share one box, so the stickers hug the words at every screen size. */}
      <div className="relative z-10">
        <h1 className="mega relative z-10 select-none text-center text-[clamp(4.6rem,19vw,19rem)]">
          <span className="hero-line-1 block overflow-hidden pb-[0.2em]"><span className="hero-word chrome block">paper</span></span>
          {/* Pulled up less than before so the p's descender clears the i's dot. */}
          <span className="hero-line-2 -mt-[0.1em] block overflow-hidden pb-[0.2em]"><span className="hero-word chrome block">wizardry</span></span>
          <span className="sr-only">: PapaWiz builds exam papers from real past-paper questions</span>
        </h1>

        <div className="hero-sticker pointer-events-none absolute inset-0 z-20">
          <div className="hero-depth absolute inset-0" data-depth="1.4">
            <Sticker name="wand" size={132} rotate={-14} className="-left-[2%] -top-[92px] scale-[0.62] md:-left-[10%] md:-top-[10%] md:scale-100" />
            <Sticker name="hundred" size={120} rotate={12} className="-right-[2%] -top-[88px] scale-[0.6] md:-right-[7%] md:bottom-[6%] md:top-auto md:scale-100" />
          </div>
          <div className="hero-depth absolute inset-0" data-depth="0.7">
            <Sticker name="sparkles" size={70} rotate={8} className="right-[3%] -top-[8%] hidden md:block" />
            <Sticker name="memo" size={92} rotate={-8} className="-bottom-[30%] -left-[16%] hidden lg:block" />
          </div>
        </div>
      </div>

      <div className="hero-sub relative z-10 mt-6 flex max-w-xl flex-col items-center gap-7 text-center md:mt-8">
        <p className="text-lg leading-snug text-white/90 md:text-[22px]">
          build <strong className="font-bold text-white">real exam papers</strong> from real past-paper questions.
          pick a syllabus, topics, marks &amp; difficulty. free, unlimited, no cap.
        </p>
        <div className="hero-cue-wrap">
          <a
            href="#tab-chaos"
            className="hero-cue label group flex items-center gap-3 rounded-full border border-white/15 bg-white/[0.04] py-2 pl-4 pr-2 text-white/80 transition-colors hover:border-white/40 hover:text-white"
          >
            scroll for the lore
            <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-full bg-[var(--color-c1)] text-black transition-transform group-hover:scale-110">
              <span className="hero-cue-arrow block text-sm leading-none">↓</span>
            </span>
          </a>
        </div>
      </div>

      <div className="hero-foot-wrap absolute inset-x-0 bottom-0">
        <div className="hero-foot label flex items-center justify-between px-4 py-4 text-white/45 md:px-6">
          <span>© 2026 papawiz</span>
          <span className="hidden sm:inline">drag the stickers. we won&apos;t judge</span>
          <span>free forever for past papers</span>
        </div>
      </div>
    </section>
  );
}
