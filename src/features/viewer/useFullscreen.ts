"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";

/** Full screen for one element. Where the device has none (iPhone), `on` still turns true and the page covers the header itself. */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false);

  useEffect(() => {
    const sync = () => setOn(document.fullscreenElement !== null && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [ref]);

  const toggle = useCallback(async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (!document.fullscreenEnabled || !ref.current) return setOn((v) => !v);
    await ref.current.requestFullscreen().catch(() => setOn(true));
  }, [ref]);

  return { on, toggle };
}
