"use client";

import { useRef, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import styles from "./landing.module.css";

type Props = { name: string; size?: number; rotate?: number; delay?: number; className?: string };

/**
 * A die-cut 3D sticker (Microsoft Fluent Emoji, MIT licence). With a mouse it can be picked up and moved;
 * on a touch screen it stays put, so it never gets in the way of scrolling.
 */
export function Sticker({ name, size = 96, rotate = 0, delay = 0, className }: Props) {
  const pos = useRef({ x: 0, y: 0, fromX: 0, fromY: 0, held: false });

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const p = pos.current;
    Object.assign(p, { held: true, fromX: e.clientX - p.x, fromY: e.clientY - p.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const p = pos.current;
    if (!p.held) return;
    p.x = e.clientX - p.fromX;
    p.y = e.clientY - p.fromY;
    e.currentTarget.style.translate = `${p.x}px ${p.y}px`;
  }
  const up = () => void (pos.current.held = false);

  return (
    <div
      aria-hidden="true"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      className={cn("absolute z-10 cursor-grab active:z-20 active:cursor-grabbing", styles.pop, className)}
      style={{ width: size, animationDelay: `${delay}ms` }}
    >
      <div className={styles.float} style={{ animationDelay: `${delay * -7}ms` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/stickers/${name}.png`}
          alt=""
          width={size}
          height={size}
          draggable={false}
          className="sticker block h-auto w-full"
          style={{ rotate: `${rotate}deg`, touchAction: "auto" }}
        />
      </div>
    </div>
  );
}
