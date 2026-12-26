import type { Mark, Measure, ShapeKind } from "./marks";
import { SHAPES } from "./marks";

export type Style = { c: string; w: number };
/** Tools with a colour and a thickness of their own. */
export type Styled = "pen1" | "pen2" | "hl" | "text" | "shape";
export type ToolId = "select" | Styled | "erase";
export type Kit = Record<Styled, Style> & { kind: ShapeKind };

export const KIT: Kit = {
  pen1: { c: "#111111", w: 1.5 },
  pen2: { c: "#e5322d", w: 1.5 },
  hl: { c: "#ffd93d", w: 12 },
  text: { c: "#111111", w: 13 },
  shape: { c: "#111111", w: 1.5 },
  kind: "rect",
};
const LINE = { min: 0.5, max: 8, step: 0.5, word: "thickness" };
export const RANGE: Record<Styled, { min: number; max: number; step: number; word: string }> = {
  pen1: LINE,
  pen2: LINE,
  shape: LINE,
  hl: { min: 6, max: 30, step: 1, word: "thickness" },
  text: { min: 8, max: 36, step: 1, word: "size" },
};
const INKS = { black: "#111111", red: "#e5322d", blue: "#1d5fe0", green: "#0b8a48", purple: "#8b3fe0" };
const BRIGHT = { yellow: "#ffd93d", green: "#7be08a", pink: "#ff8fd6", blue: "#7cc7ff", orange: "#ffb057" };
export const colours = (tool: Styled): Record<string, string> => (tool === "hl" ? BRIGHT : INKS);
export const isStyled = (tool: ToolId): tool is Styled => tool !== "select" && tool !== "erase";

const PLACE = "papawiz.viewer.pens";
/** The pens as they were left on this device. */
export function readKit(): Kit {
  try {
    const saved = JSON.parse(localStorage.getItem(PLACE) ?? "{}") as Partial<Kit>;
    const kit = { ...KIT };
    for (const tool of Object.keys(RANGE) as Styled[]) {
      const s = saved[tool];
      if (s && /^#[0-9a-f]{6}$/i.test(s.c) && s.w >= RANGE[tool].min && s.w <= RANGE[tool].max) kit[tool] = { c: s.c, w: s.w };
    }
    if (SHAPES.includes(saved.kind!)) kit.kind = saved.kind!;
    return kit;
  } catch {
    return KIT;
  }
}
export function keepKit(kit: Kit) {
  try {
    localStorage.setItem(PLACE, JSON.stringify(kit));
  } catch {}
}

/** Opacity of a highlight. It also multiplies, so the letters below stay black. */
export const HIGHLIGHT = 0.5;
export const TEXT_WEIGHT = 500;

let pencil: CanvasRenderingContext2D | null = null;
const family = () => getComputedStyle(document.body).fontFamily;
export const measure: Measure = (line, size) => {
  pencil ??= document.createElement("canvas").getContext("2d")!;
  pencil.font = `${TEXT_WEIGHT} 100px ${family()}`;
  return (pencil.measureText(line).width * size) / 100;
};
export const textFont = (size: number) => `${TEXT_WEIGHT} ${size}px ${family()}`;

export const isHighlight = (m: Mark) => m.t === "hl";
