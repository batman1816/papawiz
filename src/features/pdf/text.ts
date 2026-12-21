/**
 * Plain-text helpers for the PDF: question content JSON -> text, WinAnsi-safe strings for the
 * standard PDF fonts, and greedy word wrapping. Pure (no pdf-lib import), unit-tested.
 */

// ---------------------------------------------------------------------------------------------
// WinAnsi (Windows-1252): the only characters the 14 standard PDF fonts can encode.

const CP1252_EXTRA = [
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d,
  0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
];
const WIN_ANSI = new Set<number>([...CP1252_EXTRA]);
for (let c = 0x20; c <= 0x7e; c++) WIN_ANSI.add(c);
for (let c = 0xa1; c <= 0xff; c++) WIN_ANSI.add(c);

const REPLACE: Record<string, string> = {
  "\u00a0": " ",
  "\u2002": " ",
  "\u2003": " ",
  "\u2009": " ",
  "\u202f": " ",
  "\u200b": "",
  "\u200c": "",
  "\u200d": "",
  "\ufeff": "",
  "\u2212": "-",
  "\u2010": "-",
  "\u2011": "-",
  "\u2012": "-",
  "\u2015": "-",
  "\u2264": "<=",
  "\u2265": ">=",
  "\u2260": "=/=",
  "\u2248": "~",
  "\u2245": "~",
  "\u2261": "=",
  "\u2192": "->",
  "\u2190": "<-",
  "\u2194": "<->",
  "\u21d2": "=>",
  "\u21cc": "<=>",
  "\u21c4": "<=>",
  "\u221a": "sqrt",
  "\u221e": "infinity",
  "\u2211": "sum",
  "\u222b": "integral",
  "\u2202": "d",
  "\u2208": " in ",
  "\u2220": "angle ",
  "\u22a5": " perpendicular ",
  "\u2225": "||",
  "\u2032": "'",
  "\u2033": '"',
  "\u2234": "so ",
  "\u2235": "because ",
  "\u221d": " prop. to ",
  "\u222a": " union ",
  "\u2229": " intersect ",
  "\u2206": "Delta",
  "\u2044": "/",
  "\u2215": "/",
  "\u2218": "o",
  "\u22c5": "\u00b7",
  "\u2219": "\u00b7",
  "\u2715": "x",
  "\u2713": "v",
  "\u2714": "v",
  "\u2717": "x",
  "\u09f3": "Tk ",
  "\u2070": "^0",
  "\u2074": "^4",
  "\u2075": "^5",
  "\u2076": "^6",
  "\u2077": "^7",
  "\u2078": "^8",
  "\u2079": "^9",
  "\u207a": "^+",
  "\u207b": "^-",
  "\u207f": "^n",
  "\u2080": "0",
  "\u2081": "1",
  "\u2082": "2",
  "\u2083": "3",
  "\u2084": "4",
  "\u2085": "5",
  "\u2086": "6",
  "\u2087": "7",
  "\u2088": "8",
  "\u2089": "9",
  "\ufb01": "fi",
  "\ufb02": "fl",
  "\u03b1": "alpha",
  "\u03b2": "beta",
  "\u03b3": "gamma",
  "\u0394": "Delta",
  "\u03b4": "delta",
  "\u03b5": "epsilon",
  "\u03b8": "theta",
  "\u03bb": "lambda",
  "\u03bc": "\u00b5",
  "\u03c0": "pi",
  "\u03c1": "rho",
  "\u03c3": "sigma",
  "\u03a3": "Sigma",
  "\u03c6": "phi",
  "\u03c9": "omega",
  "\u03a9": "Ohm",
};

/** Make a string safe for the standard fonts: map common symbols, strip accents, else "?". */
export function toWinAnsi(input: string): string {
  let out = "";
  for (const ch of input.replace(/\r\n?/g, "\n")) {
    const code = ch.codePointAt(0)!;
    if (ch === "\n" || WIN_ANSI.has(code)) {
      out += ch;
      continue;
    }
    if (ch === "\t") {
      out += "  ";
      continue;
    }
    const mapped = REPLACE[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const base = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    if (base && [...base].every((c) => WIN_ANSI.has(c.codePointAt(0)!))) {
      out += base;
      continue;
    }
    if (code < 0x20) continue;
    out += "?";
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// TeX -> readable text (good enough for mark schemes; not a TeX renderer).

const TEX_SYMBOLS: Record<string, string> = {
  times: "\u00d7",
  div: "\u00f7",
  pm: "\u00b1",
  mp: "-/+",
  cdot: "\u00b7",
  le: "<=",
  leq: "<=",
  ge: ">=",
  geq: ">=",
  ne: "=/=",
  neq: "=/=",
  approx: "~",
  sim: "~",
  equiv: "=",
  to: "->",
  rightarrow: "->",
  leftarrow: "<-",
  Rightarrow: "=>",
  rightleftharpoons: "<=>",
  infty: "infinity",
  degree: "\u00b0",
  circ: "\u00b0",
  pi: "pi",
  theta: "theta",
  alpha: "alpha",
  beta: "beta",
  gamma: "gamma",
  delta: "delta",
  Delta: "Delta",
  lambda: "lambda",
  mu: "\u00b5",
  sigma: "sigma",
  Sigma: "Sigma",
  phi: "phi",
  omega: "omega",
  Omega: "Ohm",
  rho: "rho",
  epsilon: "epsilon",
  angle: "angle ",
  perp: " perpendicular ",
  parallel: "||",
  ldots: "...",
  cdots: "...",
  dots: "...",
  percent: "%",
  quad: " ",
  qquad: "  ",
};

const SUPERSCRIPT: Record<string, string> = { "2": "\u00b2", "3": "\u00b3", "1": "\u00b9" };

/** Replace `\cmd{a}{b}` style groups innermost-first. */
function replaceGroups(tex: string): string {
  let s = tex;
  for (let i = 0; i < 20; i++) {
    const before = s;
    s = s
      .replace(/\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_m, a: string, b: string) => `${wrapIfNeeded(a)}/${wrapIfNeeded(b)}`)
      .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, (_m, n: string, a: string) => `root${n}(${a})`)
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, (_m, a: string) => `sqrt(${a})`)
      .replace(/\\(?:ce|text|textrm|textbf|textit|mathrm|mathbf|mathit|operatorname|mbox|pu)\s*\{([^{}]*)\}/g, "$1")
      .replace(/\^\s*\{([^{}]*)\}/g, (_m, a: string) => sup(a))
      .replace(/_\s*\{([^{}]*)\}/g, "$1")
      .replace(/\{([^{}]*)\}/g, "$1");
    if (s === before) break;
  }
  return s;
}

function wrapIfNeeded(a: string): string {
  const t = a.trim();
  return /^[A-Za-z0-9.]+$/.test(t) ? t : `(${t})`;
}

function sup(a: string): string {
  const t = a.trim();
  if (SUPERSCRIPT[t]) return SUPERSCRIPT[t]!;
  if (t === "\\circ" || t === "o") return "\u00b0";
  return t.length === 1 ? `^${t}` : `^(${t})`;
}

export function texToText(tex: string): string {
  let s = tex;
  s = s.replace(/\\left\s*([()[\]|.])/g, (_m, c: string) => (c === "." ? "" : c)).replace(/\\right\s*([()[\]|.])/g, (_m, c: string) => (c === "." ? "" : c));
  s = s.replace(/\\left\\\{/g, "{").replace(/\\right\\\}/g, "}");
  s = s.replace(/\^\s*\\circ/g, "\u00b0");
  s = replaceGroups(s);
  s = s.replace(/\\([%$&#_{}])/g, "$1");
  s = s.replace(/\\[,;:! ]/g, " ");
  s = s.replace(/\\\\/g, " ");
  s = s.replace(/\\([A-Za-z]+)/g, (_m, name: string) => TEX_SYMBOLS[name] ?? name);
  s = s.replace(/\^([0-9])/g, (_m, d: string) => SUPERSCRIPT[d] ?? `^${d}`);
  s = s.replace(/_([A-Za-z0-9])/g, "$1");
  s = s.replace(/-+>/g, "->");
  return s.replace(/[ \t]+/g, " ").trim();
}

// ---------------------------------------------------------------------------------------------
// Content JSON -> plain text

type Json = unknown;

function isObj(v: Json): v is Record<string, Json> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function inlineText(v: Json): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(inlineText).join("");
  if (!isObj(v)) return "";
  if (v.type === "math" || v.type === "chem") return typeof v.tex === "string" ? texToText(v.tex) : "";
  if (typeof v.text === "string") return v.text;
  if (Array.isArray(v.inlines)) return v.inlines.map(inlineText).join("");
  if (Array.isArray(v.blocks)) return blocksText(v.blocks).join(" ");
  return "";
}

function cellText(v: Json): string {
  if (Array.isArray(v)) return v.map(inlineText).join(" ").trim();
  return inlineText(v).trim();
}

function blockText(b: Json): string[] {
  if (typeof b === "string") return [b];
  if (!isObj(b)) return [];
  switch (b.type) {
    case "paragraph":
      return [Array.isArray(b.inlines) ? b.inlines.map(inlineText).join("") : inlineText(b)];
    case "math_block":
    case "chem":
      return typeof b.tex === "string" ? [texToText(b.tex)] : [];
    case "image":
      return [typeof b.alt === "string" && b.alt.trim() ? `[figure: ${b.alt.trim()}]` : "[figure]"];
    case "table": {
      const rows: Json[] = [...(Array.isArray(b.header) ? b.header : []), ...(Array.isArray(b.rows) ? b.rows : [])];
      return rows.map((row) => (Array.isArray(row) ? row.map(cellText).join(" | ") : cellText(row))).filter(Boolean);
    }
    case "options": {
      const items = Array.isArray(b.items) ? b.items : [];
      return items.map((it, i) => {
        const label = isObj(it) && typeof it.label === "string" ? it.label : String.fromCharCode(65 + i);
        return `${label}  ${inlineText(it).trim()}`.trimEnd();
      });
    }
    case "list": {
      const items = Array.isArray(b.items) ? b.items : [];
      return items.map((it) => `\u2022 ${inlineText(it).trim()}`);
    }
    case "answer_space":
      return [];
    default:
      return Array.isArray(b.inlines) ? [b.inlines.map(inlineText).join("")] : [];
  }
}

function blocksText(blocks: Json[]): string[] {
  return blocks.flatMap(blockText);
}

/** Content JSON (`{"v":1,"blocks":[...]}`) as plain text, one line per block. Never throws. */
export function contentToText(content: Json): string {
  try {
    if (typeof content === "string") return content.trim();
    if (!isObj(content) || !Array.isArray(content.blocks)) return "";
    return blocksText(content.blocks)
      .map((l) => l.replace(/[ \t]+/g, " ").trim())
      .filter((l) => l.length > 0)
      .join("\n");
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------------------------
// Word wrap

export type Measure = (text: string) => number;

/** Greedy wrap. Keeps explicit newlines; breaks words longer than the line by characters. */
export function wrapText(text: string, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/ +/).filter((w) => w.length > 0);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (measure(word) <= maxWidth) {
        line = word;
        continue;
      }
      // A single word wider than the line: split it.
      let chunk = "";
      for (const ch of word) {
        if (chunk && measure(chunk + ch) > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else chunk += ch;
      }
      line = chunk;
    }
    lines.push(line);
  }
  return lines;
}

/** Shorten to fit, adding an ellipsis. */
export function truncateToWidth(text: string, maxWidth: number, measure: Measure): string {
  if (measure(text) <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && measure(`${s}\u2026`) > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}\u2026`;
}

/** A safe ASCII file name stem from a title. */
export function fileStem(title: string): string {
  const stem = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return stem || "paper";
}
