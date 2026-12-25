/**
 * Text fallback for a board mark scheme that has no picture of the real rows.
 *
 * The stored text is the real table flattened into lines, in reading order: the question's own number in front of every
 * label ("6(a)(i)"), the general marking guidance of the page glued on before the first row, page furniture
 * ("Question Answer Mark number", "Page 3 of 8"), marks as "[3]" at the ends of lines and, for some questions, text that
 * the pdf reader could not decode ("?", lone operators). This file turns those lines into rows by part, drops what
 * is not the answer and is honest where the text is damaged. Pure: no pdf-lib.
 */
import { parseText, runsPlain, type Para } from "./rich";

export type TextRow = {
  /** This row's part without the question number, "(b)(i)", or "" when it continues or is the whole question. */
  label: string;
  answer: Para[];
  guidance: Para[];
  /** Marks printed for the part ("[3]"), else null. */
  marks: number | null;
  damaged: boolean;
};

export type TextScheme = { rows: TextRow[]; truncated: boolean; dropped: number };

export const SEE_ORIGINAL = "See the original mark scheme for the working.";
export const SEE_ORIGINAL_ANSWER = "See the original mark scheme for the answer.";
export const SEE_ORIGINAL_REST = "See the original mark scheme for the rest.";

// ---------------------------------------------------------------------------------------------
// What to throw away

/** Page furniture and table headers the text reader picked up between rows. */
const NOISE: RegExp[] = [
  /^page\s*\d*\s*of\s*\[?\d*\]?$/i,
  /^(?:published|\u00a9.*|copyright.*)$/i,
  /^(?:cambridge|pearson|edexcel)\b.*\bmark\s*scheme\b.*$/i,
  /^(?:question|q\.?\s*no\.?|part)\s*(?:number\s*)?(?:answer|scheme|working|indicative content|mark|marks|guidance|additional guidance|notes|partial marks?)(?:\s+(?:number|answer|mark|marks|guidance|notes|additional guidance|partial marks?|indicative content))*\s*$/i,
  /^(?:answer|scheme)\s+marks?\s+(?:guidance|partial marks?|notes)\s*$/i,
  /^total\s*(?:for\s+question\s*\d*)?\s*[=:]?\s*(?:\[?\d{1,3}\]?)?\s*(?:marks?)?$/i,
  /^\[?total\]?\s*[=:]?\s*\[?\d{1,3}\]?$/i,
  /^total\s+marks?\s*[=:]?\s*\[?\d{0,3}\]?$/i,
  /^marks?\s+guidance$/i,
  // the header row of the next table, with that question's own words caught between the column names
  /^question\b.{0,250}\bmark\s+number\b/i,
  /^[\s.\u2026\-\u2013_]*$/,
];

/** Words of the general marking guidance that is printed above the rows of a page. */
const GENERAL =
  /(?:although spellings|spellings? of syllabus|error carried forward|\becf\b.*principle|principle (?:should|must) be|presentation of mark scheme|list rule|generic marking|marking principle|marking instruction|abbreviations?\b|examiners? should|the examiner should|should not choose between|candidates? should be awarded|annotations?\b|throughout the mark scheme|if a candidate|if an incorrect answer|award marks (?:positively|as indicated)|(?:slashes|semi colons|content in the answer column)|mark scheme (?:is|should|must)|please remember to|marks? must be (?:awarded|given)|further guidance will be|how to (?:mark|award)|credit should not be|read the entire response|non-contradictory)/i;

const isNoise = (t: string): boolean => NOISE.some((r) => r.test(t));

/** A table header glued to the end of a row: "... Question Answer Additional guidance Mark number". */
const HEADER_TAIL = /\s+Question\s+(?:(?:(?:Answer|Scheme|Additional guidance|Guidance|Indicative content|Mark|Marks|Notes|number)\s*)+$|.{0,200}?\bMark\s+Number\b.*$)/i;
/** Marks written out at the end of a line ("... to mouth; 1mark"): the Marks column already has them. */
const MARK_WORD_TAIL = /(?:\s+\d{1,2}marks?)+(?=(?:\s*\[\d{1,2}\])?$)/i;

function trimLine(para: Para): Para {
  // Word's bullet lives in the Symbol font's private area and would print as "?"
  const p: Para = { ...para, runs: para.runs.map((r) => (r.k === "t" ? { ...r, s: r.s.replace(/\uf0b7/g, "\u2022") } : r)) };
  if (!p.runs.every((r) => r.k === "t")) return p;
  const t = plain(p);
  const cut = t.replace(HEADER_TAIL, "").replace(MARK_WORD_TAIL, "").trim();
  return cut === t ? p : { ...p, runs: parseText(cut, { codes: true }) };
}

/** A long paragraph of general guidance (not a row): it ends without a mark and uses the usual vocabulary. */
function isGeneral(t: string, orig: string | null): boolean {
  const body = t.replace(new RegExp(`^(?:${orig ? `${escapeRe(orig)}|` : ""}\\d{1,2})\\s?(?=[A-Z\u2018'\u201c(\u2022])`), "");
  if (body.length < 60) return false;
  if (/\[\d{1,2}\]\s*$/.test(body)) return false;
  return GENERAL.test(body);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------------------------------------------------------------------------------------------
// Damage

const OPS = new Set(["+", "-", "\u2212", "\u00d7", "\u00f7", "=", "(", ")", "|", "/", "\u00b1", "<", ">", "\u2264", "\u2265", "\u221a", "\u2022", "*", "^"]);
const PRIVATE = /[\ue000-\uf8ff\ufffd\ufb00-\ufb06]/g;

/** 0 (clean) to 1 (hopeless): share of the text that is question marks, private-use glyphs and lone operators. */
export function damageScore(text: string): number {
  const t = text.trim();
  if (!t) return 0;
  const toks = t.split(/\s+/);
  const q = (t.match(/\?/g) ?? []).length;
  const priv = (t.match(PRIVATE) ?? []).length;
  const lone = toks.filter((x) => x.length === 1 && OPS.has(x)).length;
  const single = toks.filter((x) => x.length === 1 && /[a-z0-9]/i.test(x)).length;
  const letters = (t.match(/[a-z]/gi) ?? []).length;
  let s = (q * 3 + priv * 4) / Math.max(10, t.length) * 4;
  if (toks.length >= 6) s += (lone / toks.length) * 1.4;
  // maths cut into single symbols ("2 2 2 2 ( 8 3 ) ...") with hardly any words
  if (toks.length >= 10 && single / toks.length > 0.55 && letters / t.length < 0.35) s += 0.5;
  if (/\(cid:\d+\)/.test(t)) s += 1;
  return Math.min(1, s);
}

const DAMAGED_AT = 0.45;

/** Symbol-font glyphs the reader could not decode (brackets, roots, times signs). The bullet (U+F0B7) is harmless. */
const lostSymbols = (text: string): boolean => (text.match(/[\ue000-\uf0b6\uf0b8-\uf8ff]/g)?.length ?? 0) >= 2;

// ---------------------------------------------------------------------------------------------
// Labels

const ROMAN = /^\((?:i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii)\)$/i;
/** A part label: single letters and roman numerals only, so "(so)" or "(the)" at the start of a line is not one. */
const PART_RUN = "(?:\\((?:[a-z]|ii|iii|iv|vi|vii|viii|ix|xi|xii)\\))+";

type Line = { text: string; para: Para };

const plain = (p: Para): string => runsPlain(p.runs).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

/** Drops the first `n` characters of a paragraph (they were read from its first plain text runs). */
function sliceStart(p: Para, n: number): Para {
  if (n <= 0) return p;
  const runs = [...p.runs];
  let left = n;
  while (left > 0 && runs.length) {
    const r = runs[0]!;
    if (r.k !== "t") break;
    if (r.s.length <= left) {
      left -= r.s.length;
      runs.shift();
    } else {
      runs[0] = { ...r, s: r.s.slice(left) };
      left = 0;
    }
  }
  while (runs.length && runs[0]!.k === "t" && !(runs[0] as { s: string }).s.trim()) runs.shift();
  return { ...p, runs };
}

const normPart = (l: string): string => l.replace(/\s+/g, "").toLowerCase();

function knownParts(parts: ReadonlyArray<{ label: string | null }>, orig: string | null): Set<string> {
  const out = new Set<string>();
  for (const p of parts) {
    let l = (p.label ?? "").replace(/\s+/g, "").toLowerCase();
    if (orig && l.startsWith(orig.toLowerCase())) l = l.slice(orig.length);
    if (/^[a-z]{1,4}$/.test(l)) l = `(${l})`;
    if (l.startsWith("(")) out.add(l);
  }
  return out;
}

function topOf(label: string): string {
  const m = /^(\([a-z]+\))/i.exec(label);
  return m ? m[1]!.toLowerCase() : "";
}

function resolveLabel(raw: string, top: string, known: Set<string>): string {
  const l = raw.toLowerCase();
  const toks = l.match(/\([a-z]+\)/g) ?? [];
  if (toks.length === 1 && ROMAN.test(l) && top) {
    const full = top + l;
    if (known.size > 0) {
      if (known.has(full)) return full;
      if (known.has(l)) return l;
    }
    if (l === "(i)" && top === "(h)") return l;
    // after (d) an unbracketed (ii) is (d)(ii); a bare (i) after (c)(i) is (c)(ii) only when printed that way
    return full;
  }
  return l;
}

// ---------------------------------------------------------------------------------------------
// Marks, answer and guidance

const MARK_RE = /\[(\d{1,2})\]/g;

function stripMarks(p: Para): { para: Para | null; marks: number[]; standalone: boolean } {
  const t = plain(p);
  const marks = [...t.matchAll(MARK_RE)].map((m) => Number(m[1]));
  if (marks.length === 0) return { para: p, marks, standalone: false };
  const rest = t.replace(MARK_RE, "").trim();
  if (!rest) return { para: null, marks, standalone: true };
  // only plain text runs can be rewritten safely; otherwise the brackets stay in the line
  if (p.runs.every((r) => r.k === "t")) {
    const runs = parseText(rest.replace(/\s{2,}/g, " "), { codes: true });
    return { para: { ...p, runs }, marks, standalone: false };
  }
  return { para: p, marks, standalone: false };
}

const GUIDE_START =
  /^(?:(?:d{1,2}M|M|A|B|C|E|P|SC|DM)\d\s*(?:ft|cao|oe|dep)?\s+(?:for|if|ft|cao|dep|when|from|with|only)\b|allow\b|accept\b|ignore\b|reject\b|condone\b|do not\b|dep\b|dependent\b|award\b|max\b|www\b|nfww\b|isw\b|note\b|nb\b|n\.b\.|for example\b|e\.g\.)/i;

const GUIDE_INLINE =
  /\s(?=(?:ALLOW|ACCEPT|IGNORE|REJECT|CONDONE|DO NOT AWARD|Do not award|Allow|Accept|Ignore|Reject|Condone|NB)\b|(?:d{1,2}M|M|A|B|SC|DM)\d\s+(?:for|if|ft|cao|dep)\b)/;

/** The answer part and the guidance part of one line. */
function splitLine(p: Para): { answer: Para | null; guidance: Para | null } {
  const t = plain(p);
  if (GUIDE_START.test(t)) return { answer: null, guidance: p };
  if (!p.runs.every((r) => r.k === "t")) return { answer: p, guidance: null };
  const m = GUIDE_INLINE.exec(t);
  if (!m || m.index < 6) return { answer: p, guidance: null };
  const a = t.slice(0, m.index).trim();
  const g = t.slice(m.index).trim();
  return { answer: { ...p, runs: parseText(a, { codes: true }) }, guidance: { ...p, runs: parseText(g, { codes: true }) } };
}

/** A short, clean line that can stand as a final answer when the working is unreadable. */
function readable(t: string): boolean {
  if (t.length < 2 || t.length > 70 || damageScore(t) >= 0.15 || !/[a-z0-9]/i.test(t) || GUIDE_START.test(t) || isGeneral(t, null)) return false;
  // a marker's method line ("M1 ...") is not an answer, and "15 2" or "AD 2" is maths that lost its root or power
  if (/^(?:d{0,2}M|DM|A|B)\d\b/.test(t) || /(?:\b\d+|\b[A-Z]{1,2}) \d\b(?![.,]\d)/.test(t)) return false;
  const toks = t.split(/\s+/);
  // fragments of cut-up maths ("2 1", "marks)") are not answers; a word, a number with units or "x = 4" is
  return toks.some((x) => /[a-z]{3,}/i.test(x) || /\d[.,]?\d/.test(x)) || /=\s*[\u2212-]?\s*\d/.test(t);
}

// ---------------------------------------------------------------------------------------------
// The whole thing

export type TextOpts = { original: string | null; parts: ReadonlyArray<{ label: string | null; marks: number | null }> };

export function schemeTextRows(paras: readonly Para[], o: TextOpts): TextScheme {
  const orig = o.original?.trim() || null;
  const known = knownParts(o.parts, orig);
  let truncated = false;
  let dropped = 0;
  let lines: Line[] = [];
  for (const raw of paras) {
    const p = trimLine(raw);
    const text = plain(p);
    if (!text) continue;
    if (/^[\u2026.]{1,3}$/.test(text)) {
      truncated = true;
      continue;
    }
    if (isNoise(text)) {
      dropped++;
      continue;
    }
    lines.push({ text, para: p });
  }
  if (/[\u2026]$/.test(lines[lines.length - 1]?.text ?? "") && (lines[lines.length - 1]?.text.length ?? 0) > 3) truncated = true;

  // the general guidance printed above the first row, with the question number glued on its front
  let head = 0;
  while (head < lines.length && isGeneral(lines[head]!.text, orig)) head++;
  if (head > 0) {
    dropped += head;
    lines = lines.slice(head);
  }

  const labelRe = new RegExp(`^(?:${orig ? `${escapeRe(orig)}\\s*` : "\\d{1,2}\\s*"})?(${PART_RUN})\\s*(.*)$`, "i");
  const numRe = orig ? new RegExp(`^${escapeRe(orig)}\\s+(?=\\S)`) : null;

  type Raw = { label: string; lines: Para[] };
  const rows: Raw[] = [];
  let cur: Raw | null = null;
  let top = "";
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const { text, para } = lines[i]!;
    const m = labelRe.exec(text);
    // a label already used above is a note that starts with a bracket ("(i)Do not be concerned ..."), not a new row
    const label = m && m[1]!.length <= 16 ? resolveLabel(m[1]!, top, known) : "";
    if (m && label && !seen.has(label)) {
      seen.add(label);
      top = topOf(label) || top;
      const used = text.length - m[2]!.length;
      cur = { label, lines: [] };
      rows.push(cur);
      const rest = sliceStart(para, used);
      if (plain(rest)) cur.lines.push(rest);
      continue;
    }
    if (!cur) {
      cur = { label: "", lines: [] };
      rows.push(cur);
      const n = numRe?.exec(text);
      cur.lines.push(n && i === 0 ? sliceStart(para, n[0].length) : para);
      continue;
    }
    cur.lines.push(para);
  }

  // one row per labelled part; a part named twice continues its row
  const out: TextRow[] = [];
  for (const r of rows) {
    const before = out[out.length - 1];
    const row = buildRow(r.label, r.lines);
    if (before && r.label && before.label === r.label) {
      before.answer.push(...row.answer);
      before.guidance.push(...row.guidance);
      before.marks = row.marks ?? before.marks;
      before.damaged = before.damaged || row.damaged;
    } else out.push(row);
  }
  const partMarks = new Map<string, number>();
  for (const p of o.parts) {
    let l = (p.label ?? "").replace(/\s+/g, "").toLowerCase();
    if (orig && l.startsWith(orig.toLowerCase())) l = l.slice(orig.length);
    if (/^[a-z]{1,4}$/.test(l)) l = `(${l})`;
    if (typeof p.marks === "number") partMarks.set(l, p.marks);
  }
  for (const r of out) {
    const paper = partMarks.get(r.label);
    // the paper's own mark for the part is used when the text has none (or the text is damaged)
    if (paper !== undefined && (r.marks === null || r.damaged)) r.marks = paper;
  }
  const kept = out.filter((r) => r.answer.length > 0 || r.guidance.length > 0 || r.label);
  return { rows: kept, truncated, dropped };
}

function buildRow(label: string, lines: Para[]): TextRow {
  const marks: number[] = [];
  let standalone: number | null = null;
  const answer: Para[] = [];
  const guidance: Para[] = [];
  for (const raw of lines) {
    const s = stripMarks(raw);
    marks.push(...s.marks);
    if (s.standalone) standalone = s.marks[s.marks.length - 1] ?? standalone;
    if (!s.para) continue;
    const sp = splitLine(s.para);
    if (sp.answer) answer.push(sp.answer);
    if (sp.guidance) guidance.push(sp.guidance);
  }
  let m: number | null = standalone;
  if (m === null && marks.length === 1) m = marks[0]!;
  if (m === null && marks.length > 1) m = marks.reduce((a, b) => a + b, 0);
  if (m !== null && m > 40) m = null;
  const kept = guidance.filter((p) => damageScore(plain(p)) < DAMAGED_AT);
  const lostGuide = kept.length < guidance.length;
  guidance.splice(0, guidance.length, ...kept);
  const text = answer.map(plain).join(" ");
  // "2 2 M1 ...": the powers of a formula, left behind on their own in front of the line
  const strayPowers = lines.some((p) => /^\d \d [A-Z]/.test(plain(p)));
  const damaged = strayPowers || lostSymbols(lines.map(plain).join(" ")) || damageScore(text) >= DAMAGED_AT || (answer.length > 0 && damageScore(guidance.map(plain).join(" ")) >= 0.7 && damageScore(text) >= 0.3);
  if (damaged) {
    const finals = answer.filter((p) => readable(plain(p))).slice(-3);
    const note: Para = { runs: parseText(SEE_ORIGINAL, { i: true }) };
    return { label, answer: [...finals, note], guidance: [], marks: m, damaged: true };
  }
  if (answer.length === 0 && guidance.length > 0) return { label, answer: guidance, guidance: [], marks: m, damaged: false };
  if (answer.length === 0) return { label, answer: [{ runs: parseText(SEE_ORIGINAL_ANSWER, { i: true }) }], guidance: [], marks: m, damaged: false };
  if (lostGuide) guidance.push({ runs: parseText(SEE_ORIGINAL, { i: true }) });
  return { label, answer, guidance, marks: m, damaged: false };
}
