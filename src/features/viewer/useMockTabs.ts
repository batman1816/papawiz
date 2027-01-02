"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import type { Mock } from "./mock";

/**
 * The tabs of one browser tell each other when a mock begins or ends, so that a tab from before the mock doesn't show its mark
 * scheme. Returns the function that tells the others. Without BroadcastChannel (iPhones before 2022) nothing is told.
 */
export function useMockTabs(onNews: (mock: Mock) => void): (mock: Mock) => void {
  const channel = useRef<BroadcastChannel | null>(null);
  const heard = useEffectEvent(onNews);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const open = (channel.current = new BroadcastChannel("papawiz.mock"));
    open.onmessage = (e: MessageEvent<Mock>) => heard(e.data);
    return () => {
      channel.current = null;
      open.close();
    };
  }, []);
  return (mock) => channel.current?.postMessage(mock);
}
