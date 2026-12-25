/**
 * The mark scheme as the real documents lay it out: a table of Question | Answer | Marks | Guidance rows.
 * Pure (no pdf-lib): this file turns a paper item into rows of rich paragraphs; ./scheme-draw.ts measures and draws.
 *
 *  - multiple choice items become one-line rows of a Question | Answer | Marks table
 *  - other items become rows split by part and by mark line, taken from the stored text
 *  - AI-made items are built from their own mark scheme entries and are tagged
 *  - a re-marked item keeps the board's rows and gets a clear "new mark" row after them
 */
import { readAiItem, isMultipleChoice, aiMcqKey } from "./ai-item";
import { contentParas, parseText, runsPlain, textParas, type Para } from "./rich";
import { isRemarked, type RenderItem } from "./types";
import { SEE_ORIGINAL_ANSWER, SEE_ORIGINAL_REST, schemeTextRows } from "./scheme-text";

export type SchemeFamily = "maths" | "science" | "essay";

export type SchemeRow = {
  /** Question column: "1(b)(i)", or "" for a row that continues the part above. */
  q: string;
  answer: Para[];
  /** Marks column, printed bold and right-aligned. */
  marks: string;
  guidance: Para[];
  /** A full-width line (re-mark, AI note): text shown across the Answer and Guidance columns. */
  note?: Para[];
  tone?: "remark" | "ai";
  /** A tiny tag drawn under the question label ("AI-made"). */
  tag?: string;
};

export type SchemeBlock = {
  number: number;
  /** Question | Answer | Marks (three columns). */
  mcq: boolean;
  ai: boolean;
  rows: SchemeRow[];
};

export const AI_MADE = "AI-made";
export const AI_SCHEME_NOTE = "AI-made question: this mark scheme was written by AI and can be wrong. Check it before you use it.";

const MAX_ENTRY = 1500;

// ---------------------------------------------------------------------------------------------
// Subject family

/** Which notes page a subject gets. */
export function schemeFamily(subject: string | null | undefined): SchemeFamily {
  const s = (subject ?? "").toLowerCase();
  if (/math|statistic|further pure|mechanic|algebra|geometry|calculus|numeracy/.test(s)) return "maths";
  if (/physic|chem|biolog|science|geolog|environment|astronom|engineering|electronic|agricultur/.test(s)) return "science";
  return "essay";
}

// ---------------------------------------------------------------------------------------------
// Labels

const boardMarks = (item: RenderItem): number => (typeof item.natural_marks === "number" && Number.isFinite(item.natural_marks) ? item.natural_marks : item.marks);

/** "(b)(i)" from "7(b)(i)" given the original number "7"; bare "b" becomes "(b)". */
export function partSuffix(label: string | null | undefined, original: string | null | undefined): string {
  if (!label) return "";
  let l = label.trim();
  if (original && l.startsWith(original)) l = l.slice(original.length).trim();
  if (/^[a-z]{1,4}$/i.test(l) || /^[ivx]{1,5}$/i.test(l)) l = `(${l})`;
  return l;
}

/** The label this paper prints for a part: this paper's number, then the part's own (b)(i). */
export function questionLabel(number: number, label: string | null | undefined, original: string | null | undefined): string {
  return `${number}${partSuffix(label, original)}`;
}

// ---------------------------------------------------------------------------------------------
// Text to cells

const GUIDE_LINE = /^(?:[MABCEP]\d|SC\d|FT\b|DM\d|DB\d|allow\b|accept\b|ignore\b|reject\b|condone\b|do not\b|dep\b|dependent\b|award\b|max\b|www\b|nfww\b|isw\b|oe\b|or\b|if\b.*\b(?:scored|awarded|given)\b|e\.g\.|for example\b|note\b)/i;

function isGuideLine(p: Para): boolean {
  return GUIDE_LINE.test(runsPlain(p.runs).trim());
}

/** LaTeX commands the AI left outside $ $ get wrapped so the maths parser sees them. */
export function autoMath(s: string): string {
  if (s.includes("$") || !/\\[A-Za-z]/.test(s)) return s;
  return s.replace(/\\[A-Za-z]+(?:\s*(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}|\[[^\]]*\]|[\^_]\{?[^\s{}]*\}?))*/g, (m) => `$${m}$`);
}

const safeText = (v: unknown, max = MAX_ENTRY): string => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "");

function guidanceParas(g: unknown): Para[] {
  if (typeof g === "string") return textParas(autoMath(g), { codes: true });
  return contentParas(g, { codes: true });
}

const para = (s: string, o: { b?: boolean; i?: boolean; codes?: boolean } = {}): Para => ({ runs: parseText(autoMath(s), o) });

// ---------------------------------------------------------------------------------------------
// One item

function marksText(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? String(n) : "";
}

function remarkRow(item: RenderItem): SchemeRow {
  return {
    q: "",
    answer: [],
    guidance: [],
    marks: String(item.marks),
    tone: "remark",
    note: [{ runs: parseText(`Re-marked for this paper: the board gave ${boardMarks(item)} mark${boardMarks(item) === 1 ? "" : "s"}, this paper awards ${item.marks}.`, { b: true }) }],
  };
}

/** True when the item is drawn as a one-line multiple choice row. */
export function mcqKey(item: RenderItem): string | null {
  if (item.ai) return aiMcqKey(item);
  const key = item.answers.find((a) => a.type === "mcq_key")?.value?.trim();
  if (key) return key;
  if (item.type === "multiple_choice") {
    const first = item.answers.find((a) => a.value?.trim())?.value?.trim();
    if (first && first.length <= 3) return first;
  }
  return null;
}

function aiRows(item: RenderItem, number: number): SchemeRow[] {
  const a = readAiItem(item);
  const rows: SchemeRow[] = [];
  const ai = item.ai as { answers?: unknown; mark_scheme?: unknown } | null | undefined;
  if (!a || !ai) {
    rows.push({ q: String(number), answer: [para("Mark scheme not available for this question.", { i: true })], marks: "", guidance: [], tag: AI_MADE });
    return rows;
  }
  const raw = (list: unknown): Array<{ part: string | null; text: string; marks: number }> =>
    (typeof list === "object" && list !== null && Array.isArray((list as { entries?: unknown }).entries) ? ((list as { entries: unknown[] }).entries) : [])
      .filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null)
      .slice(0, 40)
      .map((e) => ({
        part: safeText(e.part, 12).replace(/^\(|\)$/g, "").toLowerCase() || null,
        text: safeText(e.text),
        marks: typeof e.marks === "number" && Number.isFinite(e.marks) ? Math.max(0, Math.round(e.marks)) : 0,
      }))
      .filter((e) => e.text);
  const answers = raw(ai.answers);
  const scheme = raw(ai.mark_scheme);
  const keys = [...new Set<string | null>([null, ...a.parts.map((p) => p.label.toLowerCase())])];
  let first = true;
  for (const key of keys) {
    const ans = answers.filter((e) => e.part === key);
    const sch = scheme.filter((e) => e.part === key);
    if (ans.length === 0 && sch.length === 0) continue;
    const part = key ? a.parts.find((p) => p.label.toLowerCase() === key) : undefined;
    const label = key ? `${number}(${key})` : String(number);
    const marks = sch.reduce((n, s) => n + s.marks, 0) || part?.marks || (key === null && a.parts.length === 0 ? boardMarks(item) : 0);
    if (ans.length > 0) {
      rows.push({
        q: label,
        answer: ans.flatMap((e) => textParas(autoMath(e.text))),
        marks: marksText(marks),
        guidance: sch.flatMap((e) => textParas(autoMath(e.text), { codes: true })),
        ...(first ? { tag: AI_MADE } : {}),
      });
      first = false;
    } else {
      sch.forEach((s, i) => {
        rows.push({ q: i === 0 ? label : "", answer: textParas(autoMath(s.text), { codes: true }), marks: marksText(s.marks || (sch.length === 1 ? marks : 0)), guidance: [], ...(first ? { tag: AI_MADE } : {}) });
        first = false;
      });
    }
  }
  if (first) rows.push({ q: String(number), answer: [para("Mark scheme not available for this question.", { i: true })], marks: "", guidance: [], tag: AI_MADE });
  return rows;
}

type Group = { key: string | null; answers: string[]; schemes: Array<{ paras: Para[]; guidance: Para[]; marks: number | null }> };

/** Entries grouped by part (whole-question entries first, then parts in paper order). Keeps the raw content for maths. */
function groupRaw(item: RenderItem): Group[] {
  const order = new Map(item.parts.map((p, i) => [p.id, i]));
  const groups = new Map<string | null, Group>();
  const get = (key: string | null) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, answers: [], schemes: [] }));
    return g;
  };
  for (const a of item.answers) {
    const v = safeText(a.value);
    if (v && a.type !== "mcq_key") get(a.part_id ?? null).answers.push(v);
  }
  for (const m of item.mark_scheme) {
    const paras = contentParas(m.content, { codes: true });
    const guidance = guidanceParas(m.guidance);
    if (paras.length || guidance.length) get(m.part_id ?? null).schemes.push({ paras, guidance, marks: typeof m.marks === "number" ? m.marks : null });
  }
  const rank = (k: string | null) => (k === null ? -1 : (order.get(k) ?? 1e6));
  return [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key));
}

function boardRows(item: RenderItem, number: number): SchemeRow[] {
  const groups = groupRaw(item);
  const label = (key: string | null): string => {
    if (!key) return String(number);
    const p = item.parts.find((x) => x.id === key);
    return p ? questionLabel(number, p.label, item.question_number) : String(number);
  };
  const partMarks = new Map(item.parts.map((p) => [p.id, p.marks]));
  const rows: SchemeRow[] = [];
  for (const g of groups) {
    const q = label(g.key);
    const sum = g.schemes.some((s) => s.marks !== null) ? g.schemes.reduce((a, s) => a + (s.marks ?? 0), 0) : null;
    const wholeMarks = g.key ? (partMarks.get(g.key) ?? null) : item.parts.length === 0 ? boardMarks(item) : null;
    if (g.answers.length > 0) {
      rows.push({ q, answer: g.answers.flatMap((a) => textParas(autoMath(a))), marks: marksText(sum ?? wholeMarks), guidance: g.schemes.flatMap((s) => [...s.paras, ...s.guidance]) });
      continue;
    }
    if (g.key === null && g.schemes.length > 0) {
      const text = textRows(item, number, g, wholeMarks);
      if (text.length > 0) {
        rows.push(...text);
        continue;
      }
    }
    g.schemes.forEach((s, i) => {
      const marks = s.marks ?? (g.schemes.length === 1 ? wholeMarks : null);
      rows.push({ q: i === 0 ? q : "", ...splitScheme(s.paras, s.guidance, marks) });
    });
  }
  return rows;
}

/** The stored text of a whole question as rows by part: general guidance and original numbers gone, marks in their column. */
function textRows(item: RenderItem, number: number, g: Group, wholeMarks: number | null): SchemeRow[] {
  const t = schemeTextRows(g.schemes.flatMap((s) => s.paras), { original: item.question_number, parts: item.parts });
  if (t.rows.length === 0 && t.truncated) {
    return [{ q: String(number), answer: [{ runs: parseText(SEE_ORIGINAL_ANSWER, { i: true }) }], marks: marksText(g.schemes.length === 1 ? (g.schemes[0]!.marks ?? wholeMarks) : wholeMarks), guidance: [] }];
  }
  const extra = g.schemes.flatMap((s) => s.guidance);
  const entryMarks = g.schemes.length === 1 ? g.schemes[0]!.marks : null;
  const rows: SchemeRow[] = t.rows.map((r, i) => ({
    q: r.label ? `${number}${r.label}` : i === 0 ? String(number) : "",
    answer: r.answer,
    marks: marksText(r.marks ?? (t.rows.length === 1 ? (entryMarks ?? wholeMarks) : null)),
    guidance: r.guidance,
  }));
  const last = rows[rows.length - 1];
  if (last && extra.length > 0) last.guidance = [...last.guidance, ...extra];
  if (last && t.truncated && !t.rows[t.rows.length - 1]!.damaged) last.answer = [...last.answer, { runs: parseText(SEE_ORIGINAL_REST, { i: true }) }];
  return rows;
}

/** One stored mark scheme entry as an Answer cell, a Marks cell and a Guidance cell. */
function splitScheme(paras: Para[], extra: Para[], marks: number | null): Pick<SchemeRow, "answer" | "marks" | "guidance"> {
  const answer: Para[] = [];
  const guide: Para[] = [];
  for (const p of paras) (isGuideLine(p) ? guide : answer).push(p);
  if (answer.length === 0) {
    // Only mark lines ("M1 for ...") and no answer: keep them in the Answer column so it is never empty.
    return { answer: guide, marks: marksText(marks), guidance: extra };
  }
  return { answer, marks: marksText(marks), guidance: [...guide, ...extra] };
}

/** No mark scheme is stored: the table still lists every part with its marks, and says so once. */
function unavailableRows(item: RenderItem, number: number): SchemeRow[] {
  const parts = item.parts.filter((p) => typeof p.marks === "number");
  const list = parts.length > 0 ? parts.map((p) => ({ q: questionLabel(number, p.label, item.question_number), marks: p.marks })) : [{ q: String(number), marks: boardMarks(item) }];
  return list.map((r, i) => ({ q: r.q, answer: [para(i === 0 ? "Mark scheme not available for this question." : "Not available.", { i: true })], marks: marksText(r.marks), guidance: [] }));
}

/** Rows of the mark scheme for one paper item. */
export function buildSchemeBlock(item: RenderItem, number: number): SchemeBlock {
  const key = mcqKey(item);
  const ai = !!item.ai;
  let rows: SchemeRow[];
  let mcq = false;
  if (key) {
    mcq = true;
    rows = [{ q: String(number), answer: [{ runs: parseText(key) }], marks: String(boardMarks(item)), guidance: [], ...(ai ? { tag: AI_MADE } : {}) }];
  } else if (ai) {
    rows = aiRows(item, number);
  } else {
    rows = boardRows(item, number);
    if (rows.length === 0) rows = unavailableRows(item, number);
  }
  // The notes follow the question's rows, so they can't be mistaken for part of the question above.
  if (ai) rows.push({ q: "", answer: [], guidance: [], marks: "", tone: "ai", note: [{ runs: parseText(AI_SCHEME_NOTE, { i: true }) }] });
  if (isRemarked(item)) rows.push(remarkRow(item));
  return { number, mcq, ai, rows };
}

/** Questions in order; consecutive multiple choice items share one compact table. */
export type SchemeSection = { mcq: boolean; blocks: SchemeBlock[] };

export function sectionsOf(blocks: readonly SchemeBlock[]): SchemeSection[] {
  const out: SchemeSection[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    // a block with a note row (re-mark, AI) is still a compact row: the note spans the width
    if (last && last.mcq === b.mcq) last.blocks.push(b);
    else out.push({ mcq: b.mcq, blocks: [b] });
  }
  return out;
}

export { isMultipleChoice };

// ---------------------------------------------------------------------------------------------
// Notes pages by family (our own words)

export type Principle = { title: string; body: string[]; bullets?: string[] };
export type Abbrev = [string, string];

export const PRINCIPLES: Record<SchemeFamily, Principle[]> = {
  maths: [
    { title: "Principle 1", body: ["Mark what the student has shown they can do. Marks are given for correct working and correct answers as set out in the table."], bullets: ["a correct answer with no working earns full marks unless the question says to show working", "an answer that is not in the table may still be right: use your judgement and the guidance column"] },
    { title: "Principle 2", body: ["Marks are whole numbers. Never give half marks."] },
    { title: "Principle 3", body: ["Method marks (M) are earned by a correct method even if the arithmetic slips. Accuracy marks (A) need the method mark before them."] },
    { title: "Principle 4", body: ["Do not take a mark off twice for the same mistake. If a wrong value is used correctly afterwards, follow it through (FT) where the scheme allows."] },
    { title: "Principle 5", body: ["Accept equivalent answers (oe) such as fractions, decimals and standard form, unless the question asks for a particular form. Ignore working that comes after a correct answer (isw)."] },
  ],
  science: [
    { title: "Principle 1", body: ["Mark what the student has written, not what they might have meant. Give credit for each correct marking point listed in the table."] },
    { title: "Principle 2", body: ["Marks are whole numbers. Never give half marks."] },
    { title: "Principle 3", body: ["Accept other wording that gives the same science (owtte). Ignore points that are neither right nor wrong for the question, and reject points that are wrong."] },
    { title: "Principle 4", body: ["If a student gives a list of answers, mark them one at a time. A wrong answer that contradicts a right one cancels it."] },
    { title: "Principle 5", body: ["Calculations: if a wrong value is used correctly in a later step, give the later marks (ecf). Check units and significant figures against the guidance column."] },
  ],
  essay: [
    { title: "Principle 1", body: ["Mark what the student has written. Give credit for each valid point or step of reasoning, even when it is worded differently from the table."] },
    { title: "Principle 2", body: ["Marks are whole numbers. Never give half marks."] },
    { title: "Principle 3", body: ["Point-based answers: one mark for each separate, correct point, up to the maximum for the question. Do not credit a point twice."] },
    { title: "Principle 4", body: ["Level-based answers: read the whole answer first and pick the level that fits best. Then choose a mark inside that level: higher if the answer is strong, lower if it only just reaches it."], bullets: ["a developed point with a clear reason beats a list of undeveloped ones", "a judgement that is backed by the argument is worth more than one that is only stated"] },
    { title: "Principle 5", body: ["Do not mark down for spelling or neatness unless the question asks for it. Credit clear meaning."] },
  ],
};

export const ABBREVIATIONS: Record<SchemeFamily, Abbrev[]> = {
  maths: [
    ["M", "Method mark: for a correct method, even if the answer is wrong."],
    ["A", "Accuracy mark: for a correct result. It needs the method mark that goes with it."],
    ["B", "Independent mark: earned without a method."],
    ["SC", "Special case: marks for a particular common mistake, as set out in the guidance."],
    ["FT", "Follow through: credit working that correctly uses an earlier wrong answer."],
    ["oe", "Or equivalent."],
    ["cao", "Correct answer only."],
    ["isw", "Ignore subsequent working."],
    ["nfww", "Not from wrong working."],
    ["soi", "Seen or implied."],
    ["dep", "Dependent: only awarded if the mark before it was earned."],
  ],
  science: [
    ["marking point", "One separate, correct idea. Each one earns the mark shown."],
    ["/", "Alternatives: any one of them earns the mark."],
    ["OR", "A different way to earn the same mark."],
    ["owtte", "Or words to that effect: accept other wording with the same meaning."],
    ["ORA", "Or reverse argument."],
    ["ecf", "Error carried forward: credit a later step that correctly uses an earlier wrong value."],
    ["( )", "Words in brackets help the marker but are not needed to earn the mark."],
    ["ignore", "Do not credit it, but do not treat it as a wrong answer either."],
    ["reject", "Do not credit it: it is wrong or it contradicts a correct point."],
  ],
  essay: [
    ["(1)", "One mark for the point just before it."],
    ["/", "Alternatives: any one of them earns the mark."],
    [";", "Separates different points, each worth a mark."],
    ["( )", "Words in brackets help the marker but are not needed to earn the mark."],
    ["owtte", "Or words to that effect: accept other wording with the same meaning."],
    ["ORA", "Or reverse argument."],
    ["ecf", "Error carried forward: credit a later step that correctly uses an earlier wrong value."],
    ["Level", "A band of marks for answers of a similar quality. Pick the level that fits best, then the mark inside it."],
    ["ignore / reject", "Ignore: neither credit nor penalise. Reject: do not credit."],
  ],
};

export const NOTES_TITLE: Record<SchemeFamily, string> = { maths: "Marking principles for mathematics", science: "Marking principles for sciences", essay: "Marking principles for point and level based answers" };
