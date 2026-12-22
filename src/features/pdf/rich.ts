/**
 * Mark scheme text as a small tree of runs (text, superscript, subscript, fraction, root, bar) so the
 * PDF can set it the way the real documents do. Pure: no pdf-lib. The drawing is in ./rich-draw.ts.
 *
 * Inputs it understands: the content JSON of the question bank (`{"v":1,"blocks":[...]}` with math / chem
 * inlines holding TeX), and plain strings that may hold `$tex$`, `x^2`, `10^{-3}`, `H2O`, `3/5`, `sqrt(2)`.
 */

export type Run =
  | { k: "t"; s: string; b?: boolean; i?: boolean; u?: boolean }
  | { k: "sup"; c: Run[] }
  | { k: "sub"; c: Run[] }
  /** Sub- and superscript on the same base, stacked. */
  | { k: "ss"; sup: Run[]; sub: Run[] }
  | { k: "frac"; n: Run[]; d: Run[] }
  | { k: "sqrt"; c: Run[]; idx?: Run[] }
  | { k: "over"; c: Run[]; kind: "bar" | "vec" }
  /** Chemical equilibrium arrow. */
  | { k: "eq" }
  /** A thin space (operators in maths). */
  | { k: "gap"; em: number };

export type Para = { runs: Run[]; bullet?: boolean };

const SYMBOLS: Record<string, string> = {
  times: "\u00d7", div: "\u00f7", pm: "\u00b1", mp: "\u2212/+", cdot: "\u00b7", le: "\u2264", leq: "\u2264", ge: "\u2265", geq: "\u2265",
  ne: "\u2260", neq: "\u2260", approx: "\u2248", sim: "\u223c", equiv: "\u2261", cong: "\u2245", to: "\u2192", rightarrow: "\u2192", leftarrow: "\u2190",
  leftrightarrow: "\u2194", Rightarrow: "\u21d2", Leftrightarrow: "\u21d4", implies: "\u21d2", iff: "\u21d4", uparrow: "\u2191", downarrow: "\u2193",
  infty: "\u221e", degree: "\u00b0", circ: "\u00b0", angle: "\u2220", perp: "\u22a5", parallel: "||", ldots: "\u2026", cdots: "\u2026", dots: "\u2026",
  propto: "\u221d", therefore: "\u2234", because: "\u2235", in: "\u2208", notin: "\u2209", cup: "\u222a", cap: "\u2229", sum: "\u2211", int: "\u222b",
  partial: "\u2202", nabla: "\u2207", forall: "\u2200", exists: "\u2203", emptyset: "\u2205", subset: "\u2282", subseteq: "\u2286", supset: "\u2283",
  triangle: "\u0394", ohm: "\u03a9", percent: "%", lt: "<", gt: ">", prime: "\u2032", oplus: "\u2295", otimes: "\u2297",
  alpha: "\u03b1", beta: "\u03b2", gamma: "\u03b3", delta: "\u03b4", epsilon: "\u03b5", varepsilon: "\u03b5", eta: "\u03b7", theta: "\u03b8", vartheta: "\u03b8",
  lambda: "\u03bb", mu: "\u00b5", nu: "\u03bd", rho: "\u03c1", sigma: "\u03c3", tau: "\u03c4", phi: "\u03c6", varphi: "\u03c6", chi: "\u03c7", psi: "\u03c8",
  omega: "\u03c9", pi: "\u03c0", kappa: "\u03ba", zeta: "\u03b6", xi: "\u03be", Gamma: "\u0393", Delta: "\u0394", Theta: "\u0398", Lambda: "\u039b",
  Xi: "\u039e", Pi: "\u03a0", Sigma: "\u03a3", Phi: "\u03a6", Psi: "\u03a8", Omega: "\u03a9",
};
const FUNCTIONS = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "log", "ln", "lim", "exp", "max", "min", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "det", "gcd", "mod"]);
/** Binary operators get a little air around them in maths. */
const SPACED = new Set(["=", "+", "\u2212", "\u00d7", "\u00f7", "\u00b1", "<", ">", "\u2264", "\u2265", "\u2260", "\u2248", "\u2192", "\u21d2", "\u2261", "\u223c", "\u221d", "\u2194", "\u21d4", "\u2208", "\u2282"]);

const t = (s: string, o: { b?: boolean; i?: boolean } = {}): Run => ({ k: "t", s, ...(o.b ? { b: true } : {}), ...(o.i ? { i: true } : {}) });

// ---------------------------------------------------------------------------------------------
// TeX

type Ctx = { s: string; p: number };

function skipWs(c: Ctx) {
  while (c.p < c.s.length && /\s/.test(c.s[c.p]!)) c.p++;
}

/** One TeX argument: a {group} or a single token. */
function readArg(c: Ctx, mode: "math" | "text"): Run[] {
  skipWs(c);
  if (c.s[c.p] === "{") {
    c.p++;
    const out = parseSeq(c, mode, true);
    return out;
  }
  if (c.s[c.p] === "\\") {
    const save = c.p;
    const out = parseAtom(c, mode, { prev: "start" });
    if (out.length === 0) c.p = save + 1;
    return out;
  }
  if (c.p < c.s.length) return [t(c.s[c.p++]!, mode === "math" ? { i: /[A-Za-z]/.test(c.s[c.p - 1]!) } : {})];
  return [];
}

function readRaw(c: Ctx): string {
  skipWs(c);
  if (c.s[c.p] !== "{") return c.s[c.p] ? c.s[c.p++]! : "";
  let depth = 0;
  let out = "";
  while (c.p < c.s.length) {
    const ch = c.s[c.p++]!;
    if (ch === "{") {
      if (depth++ === 0) continue;
    } else if (ch === "}") {
      if (--depth === 0) break;
    }
    out += ch;
  }
  return out;
}

type Prev = { prev: "start" | "operand" | "op" };

function mathChar(ch: string, prev: Prev["prev"]): Run[] {
  if (/[A-Za-z]/.test(ch)) return [t(ch, { i: true })];
  if (ch === "-") {
    // unary minus hugs its number
    return prev === "operand" ? [{ k: "gap", em: 0.22 }, t("\u2212"), { k: "gap", em: 0.22 }] : [t("\u2212")];
  }
  if (SPACED.has(ch)) return [{ k: "gap", em: 0.22 }, t(ch), { k: "gap", em: 0.22 }];
  if (ch === ",") return [t(","), { k: "gap", em: 0.18 }];
  return [t(ch)];
}

function parseAtom(c: Ctx, mode: "math" | "text", st: Prev): Run[] {
  const ch = c.s[c.p]!;
  if (ch === "\\") {
    c.p++;
    const m = /^[A-Za-z]+/.exec(c.s.slice(c.p));
    if (!m) {
      const sym = c.s[c.p++] ?? "";
      if (sym === "," || sym === ";" || sym === ":" || sym === " " || sym === "!") return sym === "!" ? [] : [{ k: "gap", em: sym === "," ? 0.17 : 0.3 }];
      if (sym === "\\") return [t(" ")];
      if ("%$&#_{}".includes(sym)) return [t(sym)];
      return [];
    }
    const name = m[0];
    c.p += name.length;
    switch (name) {
      case "frac":
      case "dfrac":
      case "tfrac": {
        const n = readArg(c, "math");
        const d = readArg(c, "math");
        return [{ k: "frac", n, d }];
      }
      case "sqrt": {
        skipWs(c);
        let idx: Run[] | undefined;
        if (c.s[c.p] === "[") {
          const end = c.s.indexOf("]", c.p);
          if (end > 0) {
            idx = parseSeq({ s: c.s.slice(c.p + 1, end), p: 0 }, "math", false);
            c.p = end + 1;
          }
        }
        return [{ k: "sqrt", c: readArg(c, "math"), ...(idx ? { idx } : {}) }];
      }
      case "text":
      case "textrm":
      case "mathrm":
      case "mbox":
      case "operatorname":
      case "textnormal":
        return parseSeqRaw(readRaw(c), "text");
      case "textbf":
      case "mathbf":
      case "boldsymbol":
      case "bf":
        return boldOf(readArg(c, mode));
      case "textit":
      case "mathit":
        return readArg(c, mode).map((r) => (r.k === "t" ? { ...r, i: true } : r));
      case "overline":
      case "bar":
        return [{ k: "over", c: readArg(c, "math"), kind: "bar" }];
      case "vec":
      case "overrightarrow":
        return [{ k: "over", c: readArg(c, "math"), kind: "vec" }];
      case "hat":
      case "tilde":
      case "dot":
      case "underline":
        return readArg(c, "math");
      case "ce":
      case "pu":
        return parseChem(readRaw(c));
      case "rightleftharpoons":
      case "leftrightharpoons":
      case "rightleftarrows":
        return [{ k: "gap", em: 0.25 }, { k: "eq" }, { k: "gap", em: 0.25 }];
      case "left":
      case "right": {
        skipWs(c);
        const d = c.s[c.p];
        if (d === "\\") {
          c.p++;
          const n = c.s[c.p++] ?? "";
          return n === "{" || n === "}" ? [t(n)] : n === "|" ? [t("|")] : [];
        }
        c.p++;
        return d && d !== "." ? [t(d)] : [];
      }
      case "quad":
        return [{ k: "gap", em: 1 }];
      case "qquad":
        return [{ k: "gap", em: 2 }];
      case "displaystyle":
      case "limits":
      case "nolimits":
      case "big":
      case "Big":
      case "bigg":
        return [];
      default:
        break;
    }
    if (FUNCTIONS.has(name)) return [t(name), { k: "gap", em: 0.17 }];
    const sym = SYMBOLS[name];
    if (sym !== undefined) {
      const spaced = SPACED.has(sym) && mode === "math";
      return spaced ? [{ k: "gap", em: 0.22 }, t(sym), { k: "gap", em: 0.22 }] : [t(sym)];
    }
    return [t(name)];
  }
  if (ch === "{") {
    c.p++;
    return parseSeq(c, mode, true);
  }
  c.p++;
  if (mode === "text") return [t(ch)];
  if (ch === "~") return [t(" ")];
  return mathChar(ch, st.prev);
}

function boldOf(runs: Run[]): Run[] {
  return runs.map((r) => (r.k === "t" ? { ...r, b: true } : r));
}

function parseSeqRaw(s: string, mode: "math" | "text"): Run[] {
  return parseSeq({ s, p: 0 }, mode, false);
}

/** Parse until the closing brace (when `grouped`) or the end. Handles ^ and _ after an atom. */
function parseSeq(c: Ctx, mode: "math" | "text", grouped: boolean): Run[] {
  if (mode === "text" && !grouped) {
    // \text{...} body: plain characters
    const plain = c.s.slice(c.p);
    c.p = c.s.length;
    return plain ? [t(plain)] : [];
  }
  const out: Run[] = [];
  let prev: Prev["prev"] = "start";
  let depthGuard = 0;
  while (c.p < c.s.length && depthGuard++ < 5000) {
    const ch = c.s[c.p]!;
    if (ch === "}" && grouped) {
      c.p++;
      return mode === "text" ? mergeText(out) : out;
    }
    if (mode === "math" && /\s/.test(ch)) {
      c.p++;
      continue;
    }
    if (mode === "math" && (ch === "^" || ch === "_")) {
      c.p++;
      const first = readArg(c, "math");
      let sup: Run[] | null = ch === "^" ? first : null;
      let sub: Run[] | null = ch === "_" ? first : null;
      skipWs(c);
      const next = c.s[c.p];
      if ((next === "^" && !sup) || (next === "_" && !sub)) {
        c.p++;
        const second = readArg(c, "math");
        if (next === "^") sup = second;
        else sub = second;
      }
      out.push(sup && sub ? { k: "ss", sup, sub } : sup ? { k: "sup", c: sup } : { k: "sub", c: sub ?? [] });
      prev = "operand";
      continue;
    }
    const atom = parseAtom(c, mode, { prev });
    out.push(...atom);
    const last = atom[atom.length - 1];
    if (atom.length > 0) prev = last && last.k === "t" && SPACED.has(last.s) ? "op" : last && last.k === "gap" ? "op" : "operand";
    if (mode === "math" && ch === "(") prev = "start";
    if (mode === "math" && ch === ",") prev = "start";
  }
  return mode === "text" ? mergeText(out) : out;
}

function mergeText(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (r.k === "t" && last && last.k === "t" && !last.b === !r.b && !last.i === !r.i) out[out.length - 1] = { ...last, s: last.s + r.s };
    else out.push(r);
  }
  return out;
}

/** TeX (maths mode) to runs. Never throws. */
export function parseTex(tex: string): Run[] {
  try {
    return parseSeq({ s: tex, p: 0 }, "math", false);
  } catch {
    return [t(tex)];
  }
}

// ---------------------------------------------------------------------------------------------
// Chemistry: formulae and equations

/** `H2SO4`, `Fe^{3+}`, `A -> B`, `<=>`. Digits after a letter or bracket become subscripts. */
export function parseChem(src: string): Run[] {
  const out: Run[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push(t(buf));
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (src.startsWith("<=>", i) || src.startsWith("<->", i) || src.startsWith("<-->", i)) {
      flush();
      out.push({ k: "gap", em: 0.3 }, { k: "eq" }, { k: "gap", em: 0.3 });
      i += src.startsWith("<-->", i) ? 4 : 3;
    } else if (src.startsWith("->", i) || src.startsWith("-->", i)) {
      flush();
      out.push(t("\u2192"));
      i += src.startsWith("-->", i) ? 3 : 2;
    } else if (ch === "^") {
      flush();
      i++;
      let body = "";
      if (src[i] === "{") {
        const end = src.indexOf("}", i);
        body = src.slice(i + 1, end < 0 ? src.length : end);
        i = end < 0 ? src.length : end + 1;
      } else {
        const m = /^\d*[+-]?/.exec(src.slice(i));
        body = m ? m[0] : "";
        i += body.length;
      }
      out.push({ k: "sup", c: [t(body.replace(/-/g, "\u2212"))] });
    } else if (ch === "_") {
      flush();
      i++;
      let body = "";
      if (src[i] === "{") {
        const end = src.indexOf("}", i);
        body = src.slice(i + 1, end < 0 ? src.length : end);
        i = end < 0 ? src.length : end + 1;
      } else body = src[i++] ?? "";
      out.push({ k: "sub", c: [t(body)] });
    } else if (/\d/.test(ch) && i > 0 && /[A-Za-z)\]]/.test(src[i - 1]!)) {
      const m = /^\d+/.exec(src.slice(i))!;
      flush();
      out.push({ k: "sub", c: [t(m[0])] });
      i += m[0].length;
    } else {
      buf += ch;
      i++;
    }
  }
  flush();
  return out;
}

// ---------------------------------------------------------------------------------------------
// Plain text with light markup

/** Mark codes set in bold in the guidance column: M1, A1, B2, SC1, FT, B1dep, M1A1 ... */
const STRICT_CODE = /^(?:[MABCEP]\d(?:dep|ft|FT|cao|cso)?|SC\d|DM\d|DB\d|FT|Dep)+$/;

export function isMarkCode(word: string): boolean {
  const w = word.replace(/^[(\[]+|[)\],.;:]+$/g, "");
  return w.length > 0 && w.length <= 12 && STRICT_CODE.test(w);
}

const CHEM_GROUP = /^(?:[A-Z][a-z]?\d*|\([A-Za-z0-9]+\)\d*){2,}(?:\^?\d*[+-])?$/;

function plainWord(word: string, o: { b?: boolean; i?: boolean; codes?: boolean }): Run[] {
  const lead = /^[("'\[\u201c\u2018]*/.exec(word)![0];
  const tail = /[)"'\].,;:!?\u201d\u2019]*$/.exec(word.slice(lead.length))![0];
  const core = word.slice(lead.length, word.length - tail.length);
  const wrap = (rs: Run[]): Run[] => [...(lead ? [t(lead, o)] : []), ...rs, ...(tail ? [t(tail, o)] : [])];
  if (!core) return [t(word, o)];
  if (o.codes && isMarkCode(core)) return [t(word, { ...o, b: true })];
  const fr = /^(\d{1,3})\/(\d{1,3})$/.exec(core);
  if (fr) return wrap([{ k: "frac", n: [t(fr[1]!, o)], d: [t(fr[2]!, o)] }]);
  const root = /^sqrt\((.+)\)$/.exec(core);
  if (root) return wrap([{ k: "sqrt", c: parseText(root[1]!, o) }]);
  if (core === "pi") return wrap([t("\u03c0", o)]);
  if (/^\d+pi$/.test(core)) return wrap([t(core.slice(0, -2), o), t("\u03c0", o)]);
  if (/[A-Za-z0-9)\]]\^/.test(core) || /_/.test(core)) {
    // x^2, 10^-3, m s^-2, x^{n+1}, a_1
    const runs: Run[] = [];
    let rest = core;
    let guard = 0;
    while (rest && guard++ < 50) {
      const m = /^([^^_]*)([\^_])(\{[^{}]*\}|[+\u2212-]?[A-Za-z0-9]+(?:[+\u2212-](?![A-Za-z0-9]))?)/.exec(rest);
      if (!m) {
        runs.push(t(rest, o));
        break;
      }
      if (m[1]) runs.push(t(m[1], o));
      const body = m[3]!.replace(/^\{|\}$/g, "").replace(/-/g, "\u2212");
      runs.push({ k: m[2] === "^" ? "sup" : "sub", c: parseText(body, o) });
      rest = rest.slice(m[0].length);
    }
    return wrap(runs);
  }
  if (!/^[A-Z]\d$/.test(core) && CHEM_GROUP.test(core) && /\d|\+|-/.test(core) && !isMarkCode(core)) return wrap(parseChem(core));
  return [t(word, o)];
}

/** Plain text with optional `$tex$`; mark codes bold when `codes`; minus signs and fractions tidied. */
export function parseText(src: string, o: { b?: boolean; i?: boolean; codes?: boolean } = {}): Run[] {
  const out: Run[] = [];
  const parts = src.split(/(\$[^$]+\$|\\\([^)]*\\\))/g);
  for (const part of parts) {
    if (!part) continue;
    const m = /^\$([^$]+)\$$/.exec(part) ?? /^\\\(([^)]*)\\\)$/.exec(part);
    if (m) {
      const runs = parseTex(m[1]!);
      out.push(...(o.b ? boldOf(runs) : runs));
      continue;
    }
    const text = tidyMinus(part);
    for (const tok of text.split(/(\s+)/)) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) out.push(t(tok.replace(/\n/g, " "), o));
      else out.push(...plainWord(tok, o));
    }
  }
  return mergeText(out);
}

/** Real minus signs for subtraction and negatives: " - " and "-5". */
function tidyMinus(s: string): string {
  return s.replace(/ - /g, " \u2212 ").replace(/(^|[\s(\[=,])-(?=\d|\.\d)/g, "$1\u2212").replace(/(\d)\s*\u2013\s*(?=\d)/g, "$1\u2013");
}

// ---------------------------------------------------------------------------------------------
// Content JSON

type Json = unknown;
const isObj = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

function inlineRuns(v: Json, o: { codes?: boolean }): Run[] {
  if (typeof v === "string") return parseText(v, o);
  if (Array.isArray(v)) return v.flatMap((x) => inlineRuns(x, o));
  if (!isObj(v)) return [];
  const marks = Array.isArray(v.marks) ? (v.marks as unknown[]) : [];
  const style = { b: marks.includes("bold"), i: marks.includes("italic") };
  let runs: Run[];
  if (v.type === "math") runs = typeof v.tex === "string" ? parseTex(v.tex) : [];
  else if (v.type === "chem") runs = typeof v.tex === "string" ? parseChem(v.tex.replace(/^\\ce\{([\s\S]*)\}$/, "$1")) : [];
  else if (typeof v.text === "string") runs = parseText(v.text, { ...style, ...o });
  else if (Array.isArray(v.inlines)) runs = v.inlines.flatMap((x) => inlineRuns(x, o));
  else runs = [];
  if (style.b && (v.type === "math" || v.type === "chem")) runs = boldOf(runs);
  if (marks.includes("sup")) runs = [{ k: "sup", c: runs }];
  else if (marks.includes("sub")) runs = [{ k: "sub", c: runs }];
  return runs;
}

function cellRuns(v: Json, o: { codes?: boolean }): Run[] {
  return Array.isArray(v) ? v.flatMap((x) => inlineRuns(x, o)) : inlineRuns(v, o);
}

function blockParas(b: Json, o: { codes?: boolean }): Para[] {
  if (typeof b === "string") return [{ runs: parseText(b, o) }];
  if (!isObj(b)) return [];
  switch (b.type) {
    case "paragraph":
      return [{ runs: Array.isArray(b.inlines) ? b.inlines.flatMap((x) => inlineRuns(x, o)) : inlineRuns(b, o) }];
    case "math_block":
      return typeof b.tex === "string" ? [{ runs: parseTex(b.tex) }] : [];
    case "chem":
      return typeof b.tex === "string" ? [{ runs: parseChem(b.tex.replace(/^\\ce\{([\s\S]*)\}$/, "$1")) }] : [];
    case "image":
      return [{ runs: [t(typeof b.alt === "string" && b.alt.trim() ? `[figure: ${b.alt.trim()}]` : "[figure]", { i: true })] }];
    case "table": {
      const rows: Json[] = [...(Array.isArray(b.header) ? b.header : []), ...(Array.isArray(b.rows) ? b.rows : [])];
      return rows.map((row) => {
        const cells = Array.isArray(row) ? row : [row];
        const runs: Run[] = [];
        cells.forEach((cell, i) => {
          if (i > 0) runs.push(t("  |  "));
          runs.push(...cellRuns(cell, o));
        });
        return { runs };
      });
    }
    case "options": {
      const items = Array.isArray(b.items) ? b.items : [];
      return items.map((it, i) => ({ runs: [t(`${isObj(it) && typeof it.label === "string" ? it.label : String.fromCharCode(65 + i)}  `, { b: true }), ...cellRuns(it, o)] }));
    }
    case "list": {
      const items = Array.isArray(b.items) ? b.items : [];
      return items.map((it) => ({ runs: cellRuns(it, o), bullet: true }));
    }
    case "answer_space":
      return [];
    default:
      return Array.isArray(b.inlines) ? [{ runs: b.inlines.flatMap((x) => inlineRuns(x, o)) }] : [];
  }
}

/** Question-bank content (JSON or a plain string) as paragraphs. Never throws. */
export function contentParas(content: Json, o: { codes?: boolean } = {}): Para[] {
  try {
    if (typeof content === "string") return content.split(/\n+/).filter((l) => l.trim()).map((l) => ({ runs: parseText(l.trim(), o) }));
    if (!isObj(content) || !Array.isArray(content.blocks)) return [];
    return content.blocks.flatMap((b) => blockParas(b, o)).filter((p) => p.runs.some((r) => !(r.k === "t" && !r.s.trim())));
  } catch {
    return [];
  }
}

/** Plain text of runs (for classifying lines and for tests). */
export function runsPlain(runs: readonly Run[]): string {
  return runs
    .map((r): string => {
      switch (r.k) {
        case "t":
          return r.s;
        case "sup":
          return `^${runsPlain(r.c)}`;
        case "sub":
          return runsPlain(r.c);
        case "ss":
          return `${runsPlain(r.sub)}^${runsPlain(r.sup)}`;
        case "frac":
          return `(${runsPlain(r.n)})/(${runsPlain(r.d)})`;
        case "sqrt":
          return `\u221a(${runsPlain(r.c)})`;
        case "over":
          return runsPlain(r.c);
        case "eq":
          return "\u21cc";
        case "gap":
          return "";
      }
    })
    .join("");
}

/** Paragraphs from a plain string (answers, guidance). */
export function textParas(s: string, o: { codes?: boolean } = {}): Para[] {
  return s
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ runs: parseText(l, o) }));
}
