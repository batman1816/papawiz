import { useSyncExternalStore } from "react";
import { HALF, parseSplit } from "./split";

/** What the viewer remembers on this device. A browser that blocks storage just forgets. */
const SPLIT = "papawiz.viewer.split";
const PAGES = "papawiz.viewer.scheme-pages";
const MOST_PAGES = 100;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

let split: number | null = null;
const listeners = new Set<() => void>();

export function useSplit(): number {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => (split ??= parseSplit(read(SPLIT))),
    () => HALF,
  );
}

/** `keep` is left out while the line is still being dragged. */
export function setSplit(to: number, keep = true) {
  split = to;
  if (keep) write(SPLIT, to.toFixed(4));
  listeners.forEach((changed) => changed());
}

function pages(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(read(PAGES) ?? "{}");
    return saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** The page of a mark scheme the student was last on. From 1. */
export function schemePage(id: string): number {
  const page = pages()[id];
  return Number.isInteger(page) && page! > 0 ? page! : 1;
}

export function keepSchemePage(id: string, page: number) {
  const others = Object.entries(pages()).filter(([key]) => key !== id);
  write(PAGES, JSON.stringify(Object.fromEntries([...others.slice(1 - MOST_PAGES), [id, page]])));
}
