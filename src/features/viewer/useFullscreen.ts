"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type RefObject } from "react";

const never = () => () => {};

/** Full screen for one element. Where the device has none (iPhone), `on` still turns true and the page covers the header itself. */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [real, setReal] = useState(false);
  const [covering, setCovering] = useState(false);
  const [refused, setRefused] = useState(false);
  const supported = useSyncExternalStore(never, () => document.fullscreenEnabled === true, () => false);

  useEffect(() => {
    const sync = () => setReal(document.fullscreenElement !== null && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [ref]);

  /** Only works right after a click or a key. */
  const enter = useCallback(async () => {
    if (!document.fullscreenEnabled || !ref.current) return setCovering(true);
    try {
      await ref.current.requestFullscreen();
    } catch {
      setRefused(true);
      setCovering(true);
    }
  }, [ref]);

  const leave = useCallback(async () => {
    setCovering(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  }, []);

  const on = real || covering;
  return {
    on,
    /** The device itself is in full screen, not just our page. */
    real,
    /** The device has it and lets us use it. False until the page is alive. */
    can: supported && !refused,
    enter,
    leave,
    toggle: on ? leave : enter,
  };
}
