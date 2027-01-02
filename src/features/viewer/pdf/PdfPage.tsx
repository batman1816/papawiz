"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { bitmapWidth, PHONE_PIXELS, type Box } from "./geometry";
import type { OpenDocument } from "./document";
import styles from "./text-layer.module.css";

const maxPixels = () => (matchMedia("(pointer: coarse)").matches ? PHONE_PIXELS : 2 * PHONE_PIXELS);
/** A resize or zoom has settled when nothing changed for this long. Until then the old bitmap is stretched. */
const SETTLE_MS = 150;

function useSettled(value: number): number {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0; // Safari holds on to the memory of a removed canvas otherwise
  canvas.remove();
}

type Props = {
  doc: Pick<OpenDocument, "pdf" | "TextLayer" | "queue">;
  /** From 0. */
  index: number;
  box: Box;
  pixelRatio: number;
  children?: ReactNode;
};

/** The inside of one page: its picture, and the invisible text over it that can be selected. */
export function PdfPage({ doc: { pdf, TextLayer, queue }, index, box, pixelRatio, children }: Props) {
  const picture = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"waiting" | "drawn" | "failed">("waiting");
  const pixels = useSettled(bitmapWidth(box, pixelRatio, maxPixels()));

  useEffect(() => {
    let stop = () => {};
    let stopped = false;
    const leave = queue.add(index, async () => {
      const canvas = document.createElement("canvas");
      try {
        const page = await pdf.getPage(index + 1);
        if (stopped) return;
        const viewport = page.getViewport({ scale: pixels / page.getViewport({ scale: 1 }).width });
        canvas.width = pixels;
        canvas.height = Math.round(viewport.height);
        const drawing = page.render({ canvas, viewport });
        stop = () => drawing.cancel();
        await drawing.promise;
        page.cleanup(); // its decoded pictures, up to 139 MB for one old scan. Drawing the page again decodes them again
        const old = picture.current?.querySelector("canvas");
        picture.current?.replaceChildren(canvas);
        if (old) release(old);
        setState("drawn");
      } catch {
        release(canvas);
        // a sharper copy that fails leaves the older one in place
        if (!stopped) setState((s) => (s === "drawn" ? s : "failed"));
      }
    });
    return () => {
      stopped = true;
      leave();
      stop();
    };
  }, [pdf, queue, index, pixels]);

  useEffect(() => {
    const container = text.current!;
    let stop = () => {};
    let stopped = false;
    pdf
      .getPage(index + 1)
      .then((page) => {
        if (stopped) return;
        container.style.setProperty("--user-unit", String(page.userUnit));
        const layer = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport: page.getViewport({ scale: 1 }) });
        stop = () => layer.cancel();
        return layer.render();
      })
      .then(() => {
        if (!stopped) container.append(Object.assign(document.createElement("div"), { className: styles.end }));
      })
      .catch(() => {}); // without its text the page can still be read
    return () => {
      stopped = true;
      stop();
      container.replaceChildren();
    };
  }, [pdf, TextLayer, index]);

  // a page far from the reader gives its memory back
  useEffect(() => {
    const holder = picture.current!;
    return () => {
      holder.querySelectorAll("canvas").forEach(release);
      pdf.getPage(index + 1).then((page) => page.cleanup()).catch(() => {});
    };
  }, [pdf, index]);

  return (
    <>
      {state === "waiting" && <PageSkeleton />}
      {state === "failed" && <p className="absolute inset-0 grid place-content-center p-6 text-center text-sm text-black/60">this page wouldn&apos;t load</p>}
      <div ref={picture} aria-hidden="true" className="absolute inset-0 [&>canvas]:block [&>canvas]:size-full" />
      <div ref={text} data-text-layer="" className={styles.layer} style={{ "--page-scale": box.scale } as CSSProperties} />
      {children}
    </>
  );
}

/** Grey lines on a page that is on its way. */
export function PageSkeleton() {
  return (
    <div aria-hidden="true" className="absolute inset-0 flex animate-pulse flex-col gap-[2.5%] p-[9%] *:h-[1.4%] *:shrink-0 *:rounded-full *:bg-black/[0.08]">
      <div className="mb-[4%] h-[3%]! w-2/5" />
      <div />
      <div />
      <div className="mb-[6%] w-3/4" />
      <div />
      <div />
      <div className="w-1/2" />
    </div>
  );
}
