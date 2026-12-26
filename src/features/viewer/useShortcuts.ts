"use client";

import { useEffect, useEffectEvent } from "react";

/** Letter and number keys for the viewer. Never while someone is typing, and never together with Ctrl, Cmd or Alt. */
export function useShortcuts(keys: Record<string, (() => void) | undefined>) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector("dialog[open]")) return; // the page behind it is asleep
    if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable=true]")) return;
    const run = keys[e.key.toLowerCase()];
    if (!run) return;
    e.preventDefault();
    run();
  });
  useEffect(() => {
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
