"use client";

import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { openDocument, type OpenDocument } from "./document";
import { A4, anchorAt, clampScale, fitScale, layOut, nextStep, pageBeingRead, pageTop, pagesNear, readingAnchor, scrollFor, type Anchor } from "./geometry";
import { PageSkeleton, PdfPage } from "./PdfPage";
import { Pill } from "./Pill";
import { steadySelection } from "./selection";
import { watchZoomGestures } from "./zoom-gestures";

export type PdfPaneHandle = {
  page(): number;
  pages(): number;
  goTo(page: number): void;
  zoomIn(): void;
  zoomOut(): void;
  fit(): void;
  focus(): void;
};

export type PdfPaneProps = {
  /** Same-origin address of the PDF's bytes. */
  src: string;
  /** What this is, for messages and screen readers: "question paper". */
  label: string;
  /** Open here. From 1. */
  initialPage?: number;
  onPage?(page: number, total: number): void;
  onReady?(total: number): void;
  /**
   * Drawn over each page near the reader. Position it absolutely: its parent is the page. `width` and `height` are the
   * page's CSS pixels, `scale` is CSS pixels per PDF point.
   */
  overlay?(page: { page: number; width: number; height: number; scale: number }): ReactNode;
  className?: string;
  ref?: Ref<PdfPaneHandle>;
};

/** Two blank pages stand in until the paper is open. */
const BLANK = [A4, A4];

/** One PDF that fills its parent, with its own scroll, zoom and page number. */
export function PdfPane(props: PdfPaneProps) {
  return <Pane key={props.src} {...props} />;
}

function Pane({ src, label, initialPage = 1, onPage, onReady, overlay, className, ref }: PdfPaneProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [doc, setDoc] = useState<OpenDocument | null>(null);
  const [pane, setPane] = useState({ width: 0, height: 0, pixelRatio: 1 });
  /** The scale the reader chose, or null to fit the width. */
  const [zoom, setZoom] = useState<number | null>(null);
  /** The page being read and the ones to draw, from 0. `total` is 0 until the paper is open and scrolled into place. */
  const [shown, setShown] = useState({ page: 0, first: 0, last: 0, total: 0 });

  const sizes = doc?.sizes ?? BLANK;
  const total = shown.total;
  const scale = zoom ?? fitScale(sizes, pane.width);
  const layout = useMemo(() => layOut(sizes, scale, pane), [sizes, scale, pane]);

  /** What the DOM shows now. A render that is still on its way is not in here. */
  const live = useRef({ layout, pane, scale });
  /** The reader's place, kept through every change of size. */
  const place = useRef<Anchor>(pageTop(initialPage - 1));
  /** For one zoom by hand: the spot that stays under the pointer. */
  const pinned = useRef<Anchor | null>(null);
  /** Where we last scrolled to ourselves. Rounding or the end of the paper may have moved it, so it says nothing new about the reader's place. */
  const ours = useRef({ left: 0, top: 0 });

  function scrolled() {
    const { scrollLeft: left, scrollTop: top } = scroller.current!;
    return { left, top };
  }

  /** Notes the page being read and the pages to draw. */
  function look() {
    const { layout, pane } = live.current;
    const page = pageBeingRead(layout, scrolled(), pane);
    const [first, last] = pagesNear(layout, scrolled(), pane);
    const total = doc?.sizes.length ?? 0;
    if (doc) doc.queue.reading = page;
    setShown((s) => (s.page === page && s.first === first && s.last === last && s.total === total ? s : { page, first, last, total }));
  }

  function goToPlace() {
    const { layout, pane } = live.current;
    if (!pane.width) return;
    scroller.current!.scrollTo(scrollFor(layout, pinned.current ?? place.current, pane));
    ours.current = scrolled();
    if (pinned.current) place.current = readingAnchor(layout, ours.current, pane);
    pinned.current = null;
    look();
  }

  function onScroll() {
    const { layout, pane } = live.current;
    const now = scrolled();
    if (!doc || !scroller.current!.clientHeight) return;
    if (now.top !== ours.current.top || now.left !== ours.current.left) {
      place.current = readingAnchor(layout, now, pane);
      ours.current = { left: -1, top: -1 };
    }
    look();
  }

  const settle = useEffectEvent(() => {
    live.current = { layout, pane, scale };
    goToPlace();
  });
  useLayoutEffect(() => settle(), [layout, pane, scale, doc]);

  const measure = useEffectEvent(() => {
    const { clientWidth: width, clientHeight: height } = scroller.current!;
    if (!width || !height) return; // hidden for now: keep the size and the place for when it is back
    const pixelRatio = window.devicePixelRatio || 1;
    const same = width === pane.width && height === pane.height && pixelRatio === pane.pixelRatio;
    // before the browser paints, so that a pane being resized never shows a page out of place
    if (same) goToPlace();
    else flushSync(() => setPane({ width, height, pixelRatio }));
  });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => measure());
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  const tellReady = useEffectEvent((pages: number) => onReady?.(pages));
  const tellPage = useEffectEvent((page: number, pages: number) => onPage?.(page, pages));
  // a pane that starts hidden loads nothing until it is first shown
  const seen = pane.width > 0;
  useEffect(() => (seen ? openDocument(src, setDoc, () => setFailed(true)) : undefined), [src, attempt, seen]);
  useEffect(() => {
    if (total) tellReady(total);
  }, [total]);
  useEffect(() => {
    if (total) tellPage(shown.page + 1, total);
  }, [shown.page, total]);

  /** Zooms so that a spot of the paper ends up at its point of the pane. */
  const zoomAround = useEffectEvent((spot: Anchor, to: number) => {
    pinned.current = spot;
    const next = clampScale(to);
    if (next === live.current.scale) goToPlace();
    else flushSync(() => setZoom(next));
  });
  useEffect(() => {
    const el = scroller.current!;
    const stopSelection = steadySelection(el);
    const stopGestures = watchZoomGestures(el, {
      scale: () => live.current.scale,
      spotAt: (point) => anchorAt(live.current.layout, scrolled(), live.current.pane, point),
      zoom: (spot, to) => zoomAround(spot, to),
    });
    return () => {
      stopSelection();
      stopGestures();
    };
  }, []);

  const zoomIn = () => setZoom(nextStep(scale, 1));
  const zoomOut = () => setZoom(nextStep(scale, -1));
  const fit = () => setZoom(null);
  useImperativeHandle(ref, () => ({
    page: () => (total ? shown.page : place.current.page) + 1,
    pages: () => total,
    goTo(page) {
      place.current = pageTop(Math.max(0, Math.min(page, total || page) - 1));
      goToPlace();
    },
    zoomIn,
    zoomOut,
    fit,
    focus: () => scroller.current?.focus({ preventScroll: true }),
  }));

  function onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || !total) return;
    if (e.key === "+" || e.key === "=") zoomIn();
    else if (e.key === "-" || e.key === "_") zoomOut();
    else return;
    e.preventDefault();
  }

  function tryAgain() {
    setFailed(false);
    setDoc(null);
    setAttempt((n) => n + 1);
    scroller.current?.focus({ preventScroll: true });
  }

  return (
    <div className={cn("@container relative size-full overflow-hidden", className)}>
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        className="size-full touch-pan-x touch-pan-y overflow-x-auto overflow-y-scroll overscroll-contain [overflow-anchor:none] focus-visible:rounded-none focus-visible:-outline-offset-2"
      >
        {/* before the pane is measured (so in the server's HTML too) the first page goes where it will be */}
        {!failed && !pane.width && (
          <div className="absolute inset-x-3 top-3 aspect-[595/842] bg-white @max-[480px]:top-17">
            <PageSkeleton />
          </div>
        )}
        {!failed && pane.width > 0 && (
          <div className="relative" style={{ width: layout.width, height: layout.height }}>
            {layout.pages.map((box, index) => {
              const near = total > 0 && index >= shown.first && index <= shown.last;
              return (
                <div
                  key={index}
                  role={doc ? "group" : undefined}
                  aria-label={doc ? `page ${index + 1}` : undefined}
                  data-page={index + 1}
                  className="absolute overflow-hidden bg-white"
                  style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
                >
                  {!doc && <PageSkeleton />}
                  {doc && near && (
                    <PdfPage doc={doc} index={index} box={box} pixelRatio={pane.pixelRatio}>
                      {overlay?.({ page: index + 1, width: box.width, height: box.height, scale: box.scale })}
                    </PdfPage>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <p role="status" className="sr-only">
        {total || failed ? "" : `loading the ${label}`}
      </p>
      {total > 0 && <Pill label={label} scale={scale} fitted={zoom === null} page={shown.page + 1} total={total} onIn={zoomIn} onOut={zoomOut} onFit={fit} />}
      {failed && (
        <div role="alert" className="absolute inset-0 grid place-content-center justify-items-center gap-4 p-6 text-center">
          <p className="text-sm text-ink-2">the {label} didn&apos;t load</p>
          <Button variant="secondary" onClick={tryAgain}>
            try again
          </Button>
        </div>
      )}
    </div>
  );
}
