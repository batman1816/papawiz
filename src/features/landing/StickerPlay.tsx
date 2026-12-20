"use client";

import { Draggable, gsap, useGSAP } from "@/lib/gsap";

/**
 * Page-wide sticker behaviour: every [data-drag] sticker can be grabbed and thrown,
 * and every sticker image bobs gently. Skipped for reduced-motion visitors
 * (they can still drag, without the throw or the bob).
 */
export function StickerPlay() {
  useGSAP(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const drags = Draggable.create("[data-drag]", {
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
    if (!reduce) {
      gsap.utils.toArray<HTMLElement>("[data-float]").forEach((el, i) => {
        gsap.to(el, { y: i % 2 ? -10 : 10, rotate: `+=${i % 2 ? 4 : -4}`, duration: 2.4 + (i % 5) * 0.3, yoyo: true, repeat: -1, ease: "sine.inOut", delay: (i % 7) * 0.2 });
      });
    }
    return () => drags.forEach((d) => d.kill());
  });
  return null;
}
