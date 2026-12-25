import type { Anchor } from "./geometry";

type Point = { x: number; y: number };
type Zoomer = {
  /** The scale on screen now. */
  scale(): number;
  spotAt(point: Point): Anchor;
  zoom(spot: Anchor, scale: number): void;
};

/** Ctrl or cmd + wheel, a trackpad pinch and two fingers on a screen: each zooms around the pointer. */
export function watchZoomGestures(el: HTMLElement, { scale, spotAt, zoom }: Zoomer): () => void {
  const listening = new AbortController();
  const options = { signal: listening.signal, passive: false };
  const inPane = (x: number, y: number): Point => {
    const { left, top } = el.getBoundingClientRect();
    return { x: x - left, y: y - top };
  };

  // Chrome, Edge and Firefox report a trackpad pinch as ctrl + wheel, in small steps; one notch of a mouse is a big one
  el.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const pixels = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : e.deltaY * 16;
      const step = Math.min(Math.max(pixels, -20), 20);
      zoom(spotAt(inPane(e.clientX, e.clientY)), scale() * Math.exp(-step / 100));
    },
    options,
  );

  let pinch: { spot: Anchor; scale: number; distance: number } | null = null;
  const fingers = ({ touches: [a, b] }: TouchEvent) => ({
    distance: Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY),
    middle: inPane((a!.clientX + b!.clientX) / 2, (a!.clientY + b!.clientY) / 2),
  });
  el.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 2) return void (pinch = null);
      e.preventDefault();
      const { distance, middle } = fingers(e);
      pinch = { spot: spotAt(middle), scale: scale(), distance };
    },
    options,
  );
  el.addEventListener(
    "touchmove",
    (e) => {
      if (!pinch || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const { distance, middle } = fingers(e);
      zoom({ ...pinch.spot, x: middle.x / el.clientWidth, y: middle.y }, (pinch.scale * distance) / pinch.distance);
    },
    options,
  );
  const lift = () => void (pinch = null);
  el.addEventListener("touchend", lift, options);
  el.addEventListener("touchcancel", lift, options);

  // Safari on a Mac has its own events for a trackpad pinch. On an iPhone they come with the touches above.
  type Gesture = UIEvent & { scale: number; clientX: number; clientY: number };
  let start = 1;
  const onGesture = (event: Event) => {
    event.preventDefault();
    if (navigator.maxTouchPoints > 0) return;
    const e = event as Gesture;
    if (e.type === "gesturestart") start = scale();
    else zoom(spotAt(inPane(e.clientX, e.clientY)), start * e.scale);
  };
  el.addEventListener("gesturestart", onGesture, options);
  el.addEventListener("gesturechange", onGesture, options);

  return () => listening.abort();
}
