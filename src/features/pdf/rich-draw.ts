/**
 * Sets rich runs (./rich.ts) in the standard PDF fonts: Helvetica or Times for text, the built-in Symbol font for
 * Greek letters, minus and maths symbols (no font file is bundled), and vector strokes for fraction bars, roots,
 * bars and the equilibrium arrow. Measure first (`layoutRich`), draw later (`drawRichLine`).
 */
import { rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { toWinAnsi } from "./text";
import type { Para, Run } from "./rich";

export type Family = "sans" | "serif";
export type FontSet = {
  sans: { r: PDFFont; b: PDFFont; i: PDFFont; bi: PDFFont };
  serif: { r: PDFFont; b: PDFFont; i: PDFFont; bi: PDFFont };
  symbol: PDFFont;
};

export type Style = { family: Family; size: number; b?: boolean; i?: boolean; color?: RGB };

type Atom = { w: number; up: number; down: number; draw: (page: PDFPage, x: number, y: number) => void };
type Piece = Atom & { space?: boolean };

export type RichLine = { atoms: Array<{ x: number; atom: Atom }>; width: number; up: number; down: number };

const INK = rgb(0, 0, 0);
const charsets = new WeakMap<PDFFont, Set<number>>();
function charset(f: PDFFont): Set<number> {
  let s = charsets.get(f);
  if (!s) charsets.set(f, (s = new Set(f.getCharacterSet())));
  return s;
}

function pick(fonts: FontSet, st: Style): PDFFont {
  const fam = fonts[st.family];
  return st.b && st.i ? fam.bi : st.b ? fam.b : st.i ? fam.i : fam.r;
}

const UP = 0.74;
const DOWN = 0.22;

/** A word (no spaces) as one atom: each character goes to the text font, or to Symbol, or is made safe. */
function wordAtom(text: string, st: Style, fonts: FontSet): Atom {
  const main = pick(fonts, st);
  const segs: Array<{ s: string; f: PDFFont }> = [];
  for (const raw of text) {
    // the minus sign: an en dash has the same bar and reliable widths in every viewer
    const ch = raw === "\u2212" ? "\u2013" : raw;
    const cp = ch.codePointAt(0)!;
    let f = main;
    let out = ch;
    if (charset(main).has(cp)) f = main;
    else if (charset(fonts.symbol).has(cp)) f = fonts.symbol;
    else out = toWinAnsi(ch);
    if (!out) continue;
    const last = segs[segs.length - 1];
    if (last && last.f === f) last.s += out;
    else segs.push({ s: out, f });
  }
  const size = st.size;
  const w = segs.reduce((a, g) => a + g.f.widthOfTextAtSize(g.s, size), 0);
  const color = st.color ?? INK;
  return {
    w,
    up: size * UP,
    down: size * DOWN,
    draw(page, x, y) {
      let cx = x;
      for (const g of segs) {
        page.drawText(g.s, { x: cx, y, size, font: g.f, color });
        cx += g.f.widthOfTextAtSize(g.s, size);
      }
    },
  };
}

function seq(atoms: Atom[]): Atom {
  const w = atoms.reduce((a, b) => a + b.w, 0);
  return {
    w,
    up: Math.max(0, ...atoms.map((a) => a.up)),
    down: Math.max(0, ...atoms.map((a) => a.down)),
    draw(page, x, y) {
      let cx = x;
      for (const a of atoms) {
        a.draw(page, cx, y);
        cx += a.w;
      }
    },
  };
}

function shifted(a: Atom, dy: number): Atom {
  return { w: a.w, up: a.up + dy, down: a.down - dy, draw: (p, x, y) => a.draw(p, x, y + dy) };
}

/** Runs set on one line without breaks (used inside fractions, roots, scripts). */
function inlineAtom(runs: readonly Run[], st: Style, fonts: FontSet): Atom {
  return seq(runs.flatMap((r) => runAtoms(r, st, fonts)));
}

function runAtoms(r: Run, st: Style, fonts: FontSet): Atom[] {
  const color = st.color ?? INK;
  switch (r.k) {
    case "t":
      return [wordAtom(r.s, { ...st, b: st.b || r.b, i: r.i ? !st.i : st.i }, fonts)];
    case "gap":
      return [{ w: r.em * st.size, up: 0, down: 0, draw: () => undefined }];
    case "sup": {
      const a = inlineAtom(r.c, { ...st, size: st.size * 0.68, i: false }, fonts);
      return [shifted(a, st.size * 0.36)];
    }
    case "sub": {
      const a = inlineAtom(r.c, { ...st, size: st.size * 0.68, i: false }, fonts);
      return [shifted(a, -st.size * 0.17)];
    }
    case "ss": {
      const small = { ...st, size: st.size * 0.68, i: false };
      const up = shifted(inlineAtom(r.sup, small, fonts), st.size * 0.36);
      const dn = shifted(inlineAtom(r.sub, small, fonts), -st.size * 0.17);
      const w = Math.max(up.w, dn.w);
      return [{ w, up: up.up, down: dn.down, draw: (p, x, y) => (up.draw(p, x, y), dn.draw(p, x, y)) }];
    }
    case "frac": {
      const small = { ...st, size: st.size * 0.86 };
      const n = inlineAtom(r.n, small, fonts);
      const d = inlineAtom(r.d, small, fonts);
      const axis = st.size * 0.29;
      const gap = st.size * 0.12;
      const w = Math.max(n.w, d.w) + st.size * 0.3;
      return [
        {
          w,
          up: axis + gap + n.up + n.down,
          down: Math.max(0, d.up + d.down + gap - axis),
          draw(page, x, y) {
            page.drawLine({ start: { x: x + st.size * 0.06, y: y + axis }, end: { x: x + w - st.size * 0.06, y: y + axis }, thickness: Math.max(0.4, st.size * 0.05), color });
            n.draw(page, x + (w - n.w) / 2, y + axis + gap + n.down);
            d.draw(page, x + (w - d.w) / 2, y + axis - gap - d.up);
          },
        },
      ];
    }
    case "sqrt": {
      const c = inlineAtom(r.c, st, fonts);
      const idx = r.idx ? inlineAtom(r.idx, { ...st, size: st.size * 0.6, i: false }, fonts) : null;
      const sign = st.size * 0.62;
      const top = Math.max(c.up, st.size * UP) + st.size * 0.2;
      const bottom = Math.max(c.down, st.size * 0.12);
      const lead = idx ? Math.max(0, idx.w - sign * 0.45) : 0;
      const w = lead + sign + c.w + st.size * 0.12;
      return [
        {
          w,
          up: top + st.size * 0.08,
          down: bottom,
          draw(page, x, y) {
            const x0 = x + lead;
            const t = Math.max(0.4, st.size * 0.05);
            const pts = [
              [x0, y + st.size * 0.28],
              [x0 + sign * 0.2, y + st.size * 0.36],
              [x0 + sign * 0.5, y - bottom],
              [x0 + sign, y + top],
            ] as const;
            for (let i = 0; i < pts.length - 1; i++) page.drawLine({ start: { x: pts[i]![0], y: pts[i]![1] }, end: { x: pts[i + 1]![0], y: pts[i + 1]![1] }, thickness: t, color });
            page.drawLine({ start: { x: x0 + sign, y: y + top }, end: { x: x + w, y: y + top }, thickness: t, color });
            if (idx) idx.draw(page, x, y + st.size * 0.45);
            c.draw(page, x0 + sign, y);
          },
        },
      ];
    }
    case "over": {
      const c = inlineAtom(r.c, st, fonts);
      const yTop = c.up + st.size * 0.1;
      return [
        {
          w: c.w,
          up: yTop + st.size * 0.1,
          down: c.down,
          draw(page, x, y) {
            c.draw(page, x, y);
            const t = Math.max(0.4, st.size * 0.05);
            page.drawLine({ start: { x, y: y + yTop }, end: { x: x + c.w, y: y + yTop }, thickness: t, color });
            if (r.kind === "vec") {
              page.drawLine({ start: { x: x + c.w, y: y + yTop }, end: { x: x + c.w - st.size * 0.18, y: y + yTop + st.size * 0.1 }, thickness: t, color });
              page.drawLine({ start: { x: x + c.w, y: y + yTop }, end: { x: x + c.w - st.size * 0.18, y: y + yTop - st.size * 0.1 }, thickness: t, color });
            }
          },
        },
      ];
    }
    case "eq": {
      const w = st.size * 1.05;
      return [
        {
          w,
          up: st.size * 0.5,
          down: 0,
          draw(page, x, y) {
            const t = Math.max(0.4, st.size * 0.06);
            const hy = st.size * 0.12;
            const a = y + st.size * 0.3 + hy / 2;
            const b = y + st.size * 0.3 - hy / 2 - 0.4;
            page.drawLine({ start: { x, y: a }, end: { x: x + w, y: a }, thickness: t, color });
            page.drawLine({ start: { x: x + w, y: a }, end: { x: x + w - st.size * 0.22, y: a + st.size * 0.13 }, thickness: t, color });
            page.drawLine({ start: { x, y: b }, end: { x: x + w, y: b }, thickness: t, color });
            page.drawLine({ start: { x, y: b }, end: { x: x + st.size * 0.22, y: b - st.size * 0.13 }, thickness: t, color });
          },
        },
      ];
    }
  }
}

/** Top-level pieces: words are breakable, anything stuck to a word stays with it. */
function pieces(runs: readonly Run[], st: Style, fonts: FontSet): Piece[] {
  const out: Piece[] = [];
  let group: Atom[] = [];
  const flush = () => {
    if (group.length) out.push(group.length === 1 ? group[0]! : seq(group));
    group = [];
  };
  const spaceW = pick(fonts, st).widthOfTextAtSize(" ", st.size);
  for (const r of runs) {
    if (r.k === "t") {
      const parts = r.s.split(/( +)/);
      for (const part of parts) {
        if (!part) continue;
        if (/^ +$/.test(part)) {
          flush();
          out.push({ w: spaceW * part.length, up: 0, down: 0, space: true, draw: () => undefined });
        } else group.push(...runAtoms({ ...r, s: part }, st, fonts));
      }
    } else if (r.k === "gap") {
      group.push(...runAtoms(r, st, fonts));
    } else group.push(...runAtoms(r, st, fonts));
  }
  flush();
  return out;
}

/** Wrap runs to `width`. Lines carry their own ascent / descent so fractions get room. */
export function layoutRich(runs: readonly Run[], st: Style, width: number, fonts: FontSet): RichLine[] {
  const ps = pieces(runs, st, fonts);
  const lines: RichLine[] = [];
  let cur: RichLine = { atoms: [], width: 0, up: st.size * UP, down: st.size * DOWN };
  const newLine = () => {
    lines.push(cur);
    cur = { atoms: [], width: 0, up: st.size * UP, down: st.size * DOWN };
  };
  for (const p of ps) {
    if (p.space) {
      if (cur.atoms.length > 0) cur.width += p.w;
      continue;
    }
    if (cur.atoms.length > 0 && cur.width + p.w > width + 0.01) {
      // drop the trailing space
      newLine();
    }
    cur.atoms.push({ x: cur.width, atom: p });
    cur.width += p.w;
    cur.up = Math.max(cur.up, p.up);
    cur.down = Math.max(cur.down, p.down);
  }
  if (cur.atoms.length > 0 || lines.length === 0) lines.push(cur);
  // trailing spaces were added before the break decision; recompute widths honestly
  for (const l of lines) {
    const last = l.atoms[l.atoms.length - 1];
    l.width = last ? last.x + last.atom.w : 0;
  }
  return lines;
}

export function drawRichLine(page: PDFPage, line: RichLine, x: number, baseline: number, align: "left" | "centre" | "right" = "left", boxWidth = 0): void {
  const dx = align === "left" ? 0 : align === "centre" ? (boxWidth - line.width) / 2 : boxWidth - line.width;
  for (const a of line.atoms) a.atom.draw(page, x + dx + a.x, baseline);
}

/** One printed line of a cell: the laid-out line, its leading, the gap above it, and whether it carries a bullet. */
export type FlatLine = { line: RichLine; lead: number; gap: number; indent: number; bullet: boolean };

/**
 * Paragraphs set to a width as flat lines. A line is as tall as the leading, or taller when it holds a fraction.
 * The gap between paragraphs sits above the first line of the next one.
 */
export function flattenParas(paras: readonly Para[], st: Style, width: number, fonts: FontSet, o: { leading?: number; gap?: number } = {}): FlatLine[] {
  const leading = o.leading ?? st.size * 1.22;
  const gap = o.gap ?? 2;
  const out: FlatLine[] = [];
  paras.forEach((p, pi) => {
    const indent = p.bullet ? 9 : 0;
    const lines = layoutRich(p.runs, st, Math.max(20, width - indent), fonts);
    lines.forEach((line, li) => {
      out.push({ line, lead: Math.max(leading, line.up + line.down + st.size * 0.16), gap: li === 0 && pi > 0 ? gap : 0, indent, bullet: !!p.bullet && li === 0 });
    });
  });
  return out;
}

export const flatHeight = (lines: readonly FlatLine[]): number => lines.reduce((a, l) => a + l.lead + l.gap, 0);

/** Draw flat lines from `top` down; returns the y below the last. */
export function drawFlat(page: PDFPage, lines: readonly FlatLine[], x: number, top: number, st: Style, fonts: FontSet): number {
  let y = top;
  for (const l of lines) {
    y -= l.gap;
    const base = y - l.lead + (l.lead - (l.line.up + l.line.down)) / 2 + l.line.down;
    if (l.bullet) wordAtom("\u2022", st, fonts).draw(page, x, base);
    drawRichLine(page, l.line, x + l.indent, base);
    y -= l.lead;
  }
  return y;
}

/** Width of plain text in a style (headers, labels). */
export function textWidth(s: string, st: Style, fonts: FontSet): number {
  return wordAtom(s, st, fonts).w;
}

export function drawText(page: PDFPage, s: string, x: number, y: number, st: Style, fonts: FontSet): void {
  if (s) wordAtom(s, st, fonts).draw(page, x, y);
}
