/**
 * What a student can put on a page, and the maths for it. Pure, so it can be tested. Coordinates are PDF points from the top
 * left corner of the page as it is shown, so a mark stays in its place at every zoom and in every width.
 */
type Look = { /** "#1a1a1a" */ c: string; /** Thickness, or the size of the letters. */ w: number };
export const SHAPES = ["line", "arrow", "rect", "oval"] as const;
export type ShapeKind = (typeof SHAPES)[number];
/** `p` is one flat list, [x, y, x, y], rounded to a tenth of a point: the smallest way to save it. */
export type Stroke = Look & { t: "pen" | "hl"; p: number[] };
/** From corner to corner, or from start to tip. */
export type Shape = Look & { t: ShapeKind; p: number[] };
/** Its top left corner, and its lines. */
export type Words = Look & { t: "text"; p: number[]; x: string };
export type Mark = Stroke | Shape | Words;

export type Point = { x: number; y: number };
export type Rect = { left: number; top: number; right: number; bottom: number };
type Page = { width: number; height: number };
/** How wide a line of text is at a size. */
export type Measure = (line: string, size: number) => number;

export const LINE_HEIGHT = 1.25;
export const TEXT_MAX = 1000;
const round = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), Math.max(low, high));

/* ---- lines ---- */

/** The points worth keeping: leaves out every one that is within `tolerance` of the line between its neighbours (Douglas-Peucker). */
export function simplify(p: number[], tolerance = 0.25): number[] {
  const n = p.length / 2;
  if (n < 3) return p.map(round);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const todo: [number, number][] = [[0, n - 1]];
  while (todo.length) {
    const [from, to] = todo.pop()!;
    let worst = 0;
    let at = 0;
    for (let i = from + 1; i < to; i++) {
      const d = toSegment(p[2 * i]!, p[2 * i + 1]!, p[2 * from]!, p[2 * from + 1]!, p[2 * to]!, p[2 * to + 1]!);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst <= tolerance) continue;
    keep[at] = 1;
    todo.push([from, at], [at, to]);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(round(p[2 * i]!), round(p[2 * i + 1]!));
  return out;
}

function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const along = dx || dy ? clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
  return Math.hypot(x - ax - along * dx, y - ay - along * dy);
}

/** One step of a drawing: move, line, curve or close. The screen and the PDF both draw from these. */
export type Step = ["M", number, number] | ["L", number, number] | ["C", number, number, number, number, number, number] | ["Z"];

/** A turn sharper than this stays a corner. */
const CORNER = Math.cos((70 * Math.PI) / 180);

/** A smooth line through all the points. */
function curve(p: number[]): Step[] {
  const n = p.length / 2;
  const steps: Step[] = [["M", p[0]!, p[1]!]];
  if (n === 1) return [...steps, ["L", p[0]! + 0.01, p[1]!]]; // a dot
  const length: number[] = [];
  const ux: number[] = [];
  const uy: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = p[2 * i + 2]! - p[2 * i]!;
    const dy = p[2 * i + 3]! - p[2 * i + 1]!;
    const l = Math.hypot(dx, dy) || 1e-6;
    length.push(l);
    ux.push(dx / l);
    uy.push(dy / l);
  }
  /** The direction at a point between two pieces, as on a circle through all three. Null at a corner. */
  const turn = (i: number): [number, number] | null => {
    if (i === 0 || i === n - 1 || ux[i - 1]! * ux[i]! + uy[i - 1]! * uy[i]! < CORNER) return null;
    const x = ux[i - 1]! * length[i]! + ux[i]! * length[i - 1]!;
    const y = uy[i - 1]! * length[i]! + uy[i]! * length[i - 1]!;
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  for (let i = 0; i < n - 1; i++) {
    const [ax, ay, bx, by] = [p[2 * i]!, p[2 * i + 1]!, p[2 * i + 2]!, p[2 * i + 3]!];
    const l = length[i]!;
    const [sx, sy] = turn(i) ?? [ux[i]!, uy[i]!];
    const [ex, ey] = turn(i + 1) ?? [ux[i]!, uy[i]!];
    // a short neighbour keeps a long straight piece from bulging
    const start = Math.min(l / 3, length[i - 1] ?? l);
    const end = Math.min(l / 3, length[i + 1] ?? l);
    steps.push(["C", ax + sx * start, ay + sy * start, bx - ex * end, by - ey * end, bx, by]);
  }
  return steps;
}

/** The lines of a mark. Text has none. */
export function stepsOf(mark: Mark): Step[] {
  if (mark.t === "text") return [];
  if (mark.t === "pen" || mark.t === "hl") return curve(mark.p);
  const [ax = 0, ay = 0, bx = 0, by = 0] = mark.p;
  if (mark.t === "line") return [["M", ax, ay], ["L", bx, by]];
  if (mark.t === "rect") return [["M", ax, ay], ["L", bx, ay], ["L", bx, by], ["L", ax, by], ["Z"]];
  if (mark.t === "arrow") {
    const long = Math.min(6 + mark.w * 3, Math.hypot(bx - ax, by - ay));
    const back = Math.atan2(ay - by, ax - bx);
    const wing = (side: number): Step => ["L", bx + long * Math.cos(back + side), by + long * Math.sin(back + side)];
    return [["M", ax, ay], ["L", bx, by], wing(0.45), ["M", bx, by], wing(-0.45)];
  }
  const [cx, cy, rx, ry] = [(ax + bx) / 2, (ay + by) / 2, Math.abs(bx - ax) / 2, Math.abs(by - ay) / 2];
  const [kx, ky] = [rx * 0.5523, ry * 0.5523];
  return [
    ["M", cx + rx, cy],
    ["C", cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry],
    ["C", cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ["C", cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry],
    ["C", cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy],
    ["Z"],
  ];
}

export const svgPath = (mark: Mark) => stepsOf(mark).map(([kind, ...at]) => kind + at.map((n) => Math.round(n * 100) / 100).join(" ")).join("");

/** The same lines as many short straight ones, for finding out what was touched. */
export function flatten(steps: Step[]): number[][] {
  const lines: number[][] = [];
  let line: number[] = [];
  for (const step of steps) {
    if (step[0] === "M") lines.push((line = [step[1], step[2]]));
    else if (step[0] === "L") line.push(step[1], step[2]);
    else if (step[0] === "Z") line.push(line[0]!, line[1]!);
    else {
      const [, ax, ay, bx, by, x, y] = step;
      const [ox, oy] = line.slice(-2) as [number, number];
      const parts = Math.hypot(x - ox, y - oy) < 6 ? 2 : 8;
      for (let i = 1; i <= parts; i++) {
        const t = i / parts;
        const s = 1 - t;
        line.push(s ** 3 * ox + 3 * s * s * t * ax + 3 * s * t * t * bx + t ** 3 * x, s ** 3 * oy + 3 * s * s * t * ay + 3 * s * t * t * by + t ** 3 * y);
      }
    }
  }
  return lines;
}

/* ---- where a mark is ---- */

/** Marks are never changed, only replaced, so a box can be kept. The eraser asks for hundreds of them at every move. */
const boxes = new WeakMap<Mark, Rect>();

export function boxOf(mark: Mark, measure: Measure): Rect {
  if (mark.t === "text") return findBox(mark, measure); // changes when the font has loaded
  const known = boxes.get(mark);
  if (known) return known;
  const box = findBox(mark, measure);
  boxes.set(mark, box);
  return box;
}

function findBox(mark: Mark, measure: Measure): Rect {
  if (mark.t === "text") {
    const lines = mark.x.split("\n");
    const [left = 0, top = 0] = mark.p;
    return { left, top, right: left + Math.max(...lines.map((l) => measure(l, mark.w))), bottom: top + lines.length * mark.w * LINE_HEIGHT };
  }
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const line of flatten(stepsOf(mark))) {
    for (let i = 0; i < line.length; i += 2) {
      box.left = Math.min(box.left, line[i]!);
      box.right = Math.max(box.right, line[i]!);
      box.top = Math.min(box.top, line[i + 1]!);
      box.bottom = Math.max(box.bottom, line[i + 1]!);
    }
  }
  const half = mark.w / 2;
  return { left: box.left - half, top: box.top - half, right: box.right + half, bottom: box.bottom + half };
}

/** Is this spot on the mark, give or take `reach` points? */
export function touches(mark: Mark, { x, y }: Point, reach: number, measure: Measure): boolean {
  const box = boxOf(mark, measure);
  if (x < box.left - reach || x > box.right + reach || y < box.top - reach || y > box.bottom + reach) return false;
  if (mark.t === "text") return true;
  const near = mark.w / 2 + reach;
  return flatten(stepsOf(mark)).some((line) => {
    for (let i = 0; i + 3 < line.length; i += 2) if (toSegment(x, y, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!) <= near) return true;
    return false;
  });
}

/** The one on top at this spot. Highlights lie under everything else. */
export function topmost(marks: Mark[], at: Point, reach: number, measure: Measure): Mark | undefined {
  const hit = (m: Mark) => touches(m, at, reach, measure);
  return marks.findLast((m) => m.t !== "hl" && hit(m)) ?? marks.findLast((m) => m.t === "hl" && hit(m));
}

/** Moved, but never off the page. */
export function moved<M extends Mark>(mark: M, dx: number, dy: number, page: Page, measure: Measure): M {
  const box = boxOf(mark, measure);
  const x = clamp(dx, -box.left, page.width - box.right);
  const y = clamp(dy, -box.top, page.height - box.bottom);
  return { ...mark, p: mark.p.map((n, i) => round(n + (i % 2 ? y : x))) };
}

/** Letters as people see them: a Bangla vowel sign stays with its consonant, an emoji in one piece. */
function lettersOf(word: string): string[] {
  if (typeof Intl.Segmenter === "function") return Array.from(new Intl.Segmenter().segment(word), (s) => s.segment);
  return word.match(/\P{M}[\p{M}\u200c\u200d]*/gu) ?? [word]; // browsers from before 2021, Firefox from before 2024
}

/** Breaks lines that are too wide, between words where possible. */
export function wrap(text: string, size: number, width: number, measure: Measure): string {
  const fits = (s: string) => measure(s, size) <= width;
  return text
    .replace(/\s+$/, "")
    .split("\n")
    .flatMap((line) => {
      const out: string[] = [];
      let now = "";
      for (const word of line.split(/(?<= )/)) {
        if (fits((now + word).trimEnd())) {
          now += word;
          continue;
        }
        if (now) out.push(now.trimEnd());
        now = "";
        for (const letter of lettersOf(word)) {
          if (now && !fits((now + letter).trimEnd())) {
            out.push(now);
            now = "";
          }
          now += letter;
        }
      }
      return [...out, now.trimEnd()];
    })
    .join("\n");
}

/* ---- saving ---- */

const isNumbers = (p: unknown): p is number[] => Array.isArray(p) && p.length % 2 === 0 && p.every((n) => typeof n === "number" && Number.isFinite(n));

/** What came out of the database, without anything this version can't draw. */
export function readMarks(value: unknown): Mark[] {
  if (!Array.isArray(value)) return [];
  return (value as (Partial<Record<"c" | "t" | "x" | "w" | "p", unknown>> | null)[]).filter((m) => {
    if (!m || typeof m !== "object" || !isNumbers(m.p) || typeof m.w !== "number" || !(m.w > 0) || typeof m.c !== "string" || !/^#[0-9a-f]{6}$/i.test(m.c)) return false;
    if (m.t === "text") return typeof m.x === "string" && m.p.length === 2;
    return m.t === "pen" || m.t === "hl" ? m.p.length >= 2 : SHAPES.includes(m.t as ShapeKind) && m.p.length === 4;
  }) as Mark[];
}

/**
 * Two versions that grew from the same one, together: what I added and rubbed out, done to theirs. Used when another tab saved
 * in the meantime, and for undo.
 */
export function merge(base: Mark[], mine: Mark[], theirs: Mark[]): Mark[] {
  if (base === theirs) return mine;
  const text = (m: Mark) => JSON.stringify([m.t, m.c, m.w, m.p, m.t === "text" ? m.x : 0]);
  const had = new Set(base.map(text));
  const have = new Set(mine.map(text));
  const there = new Set(theirs.map(text));
  const added = mine.filter((m) => !had.has(text(m)) && !there.has(text(m)));
  const left = theirs.filter((m) => !had.has(text(m)) || have.has(text(m)));
  return added.length || left.length < theirs.length ? [...left, ...added] : theirs;
}
