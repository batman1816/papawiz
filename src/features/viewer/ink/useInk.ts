"use client";

import { useEffect, useEffectEvent, useState, useSyncExternalStore, type RefObject } from "react";
import type { ViewerPaper } from "../paper";
import { inkBackend } from "./backend";
import type { Mark } from "./marks";
import { InkStore, type InkState, type PageId } from "./store";
import { isStyled, KIT, keepKit, readKit, type Kit, type Style, type Styled, type ToolId } from "./tools";

const NOTHING: InkState = { status: "idle", problem: null, canUndo: false, canRedo: false };
const still = () => () => {};
const typing = (target: EventTarget | null) => target instanceof Element && target.closest("input:not([type=range]), textarea, select") !== null;

export type Ink = ReturnType<typeof useInk>;

/** Everything about drawing that is not on one page: is it on, which tool, what is selected, undo. */
export function useInk(paper: ViewerPaper, root: RefObject<HTMLElement | null>, { onTravel }: { /** Something changed on this page: bring it into view. */ onTravel: (id: PageId) => void }) {
  const [store] = useState(() => (paper.key && paper.me ? new InkStore(inkBackend(paper.key)) : null));
  const state = useSyncExternalStore(store?.subscribe ?? still, store?.getState ?? (() => NOTHING), () => NOTHING);
  const [on, setOn] = useState(false);
  const [tool, setTool] = useState<ToolId>("pen1");
  const [kit, setKit] = useState(() => (typeof window === "undefined" ? KIT : readKit()));
  /** The small second pill with colours and thickness. */
  const [options, setOptions] = useState(false);
  const [selected, setSelected] = useState<{ id: PageId; mark: Mark } | null>(null);
  /** A stylus was used: from now on fingers scroll. */
  const [stylus, setStylus] = useState(false);

  useEffect(() => {
    if (!store) return;
    void store.open();
    const hidden = () => document.visibilityState === "hidden" && store.leave();
    const leave = () => store.leave();
    const online = () => store.retry();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("online", online);
      store.close();
    };
  }, [store]);

  function turn(to: boolean) {
    setOn(to);
    setOptions(false);
    setSelected(null);
  }

  function pick(next: ToolId) {
    setSelected(null);
    // the same tool again shows its colours. The shapes always do: there is one to choose
    setOptions(isStyled(next) && (next === tool ? !options : next === "shape"));
    setTool(next);
  }

  function change(next: Kit) {
    setKit(next);
    keepKit(next);
  }

  function step(way: "undo" | "redo") {
    setSelected(null);
    const id = store?.[way]();
    if (id) onTravel(id);
  }

  function remove() {
    if (!store || !selected) return;
    store.change(selected.id, store.marks(selected.id).filter((m) => m !== selected.mark));
    setSelected(null);
  }

  // before everyone else hears the key, so that what it closes for them is still open when we look
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!on || e.defaultPrevented || typing(e.target) || document.querySelector("dialog[open]")) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "z" || key === "y")) {
      e.preventDefault();
      return step(key === "y" || e.shiftKey ? "redo" : "undo");
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (key === "escape") {
      if (root.current?.querySelector("details[open], [role=dialog]:not([hidden])")) return;
      if (options) setOptions(false);
      else if (selected) setSelected(null);
      else turn(false);
    } else if (key === "1" || key === "2") {
      setSelected(null);
      setOptions(false);
      setTool(key === "1" ? "pen1" : "pen2");
    } else if ((key === "delete" || key === "backspace") && selected) {
      e.preventDefault();
      remove();
    }
  });
  useEffect(() => {
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  return {
    store,
    state,
    on: on && store !== null,
    turn,
    tool,
    pick,
    kit,
    restyle: (which: Styled, style: Partial<Style>) => change({ ...kit, [which]: { ...kit[which], ...style } }),
    pickShape: (kind: Kit["kind"]) => change({ ...kit, kind }),
    options,
    closeOptions: () => setOptions(false),
    selected,
    select: setSelected,
    remove,
    undo: () => step("undo"),
    redo: () => step("redo"),
    stylus,
    sawStylus: () => setStylus(true),
  };
}
