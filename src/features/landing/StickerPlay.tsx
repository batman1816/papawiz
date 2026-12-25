"use client";

import { Draggable, gsap, useGSAP } from "@/lib/gsap";

type Idle = (cb: () => void) => number;

/**
 * Page-wide sticker behaviour: every [data-drag] sticker can be grabbed and thrown,
 * and every sticker image bobs gently while it is on screen.
 *
 * Set up when the browser is idle, so it stays out of the first paint and hydration.
 * Reduced-motion visitors get no bob and no throw (they can still drag).
 * Stickers are decorative (aria-hidden, not focusable), so there is no keyboard version.
 */
export function StickerPlay() {
  useGSAP(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let drags: Draggable[] = [];
    let io: IntersectionObserver | undefined;
    const floats: gsap.core.Tween[] = [];

    const setup = () => {
      drags = Draggable.create("[data-drag]", {
        type: "x,y",
        inertia: !reduce,
        zIndexBoost: true,
        onPress() {
          gsap.to(this.target, { scale: 1.12, duration: 0.2, ease: "back.out(3)" });
        },
        onRelease() {
          gsap.to(this.target, { scale: 1, duration: 0.35, ease: "elastic.out(1, 0.5)" });
        },
      });
      if (reduce) return;

      // The bob only runs for stickers that are on screen: off-screen ones are paused,
      // so a long page doesn't spend every frame moving things nobody can see.
      const byEl = new Map<Element, gsap.core.Tween>();
      gsap.utils.toArray<HTMLElement>("[data-float]").forEach((el, i) => {
        const tween = gsap.to(el, {
          y: i % 2 ? -10 : 10,
          rotate: `+=${i % 2 ? 4 : -4}`,
          duration: 2.4 + (i % 5) * 0.3,
          yoyo: true,
          repeat: -1,
          ease: "sine.inOut",
          delay: (i % 7) * 0.2,
          paused: true,
        });
        floats.push(tween);
        byEl.set(el, tween);
      });
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            const t = byEl.get(e.target);
            if (t) t.paused(!e.isIntersecting);
          }
        },
        { rootMargin: "120px 0px" },
      );
      byEl.forEach((_, el) => io!.observe(el));
    };

    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const idle: Idle = w.requestIdleCallback ? (cb) => w.requestIdleCallback!(cb, { timeout: 2000 }) : (cb) => window.setTimeout(cb, 300);
    const handle = idle(setup);

    return () => {
      if (w.cancelIdleCallback) w.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      io?.disconnect();
      floats.forEach((t) => t.kill());
      drags.forEach((d) => d.kill());
    };
  });
  return null;
}
