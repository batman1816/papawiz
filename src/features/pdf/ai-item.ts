/**
 * AI-made questions in the PDF: they have no crop, so they are typeset as text. Pure, like answer.ts: this file turns
 * the stored JSON into wrapped lines (question number, stem, parts with [marks] at the right edge, answer lines sized
 * by marks, a small "AI-made question" tag) and into the mark scheme / worked solution lines of the teacher copy.
 * The renderer measures and draws; the layout only needs the line heights. Everything read here is untrusted.
 */
import type { AnswerLine, Measure } from "./answer";
import { buildSolutionLines, cleanSolutionText } from "./solution";
import { toWinAnsi, wrapText } from "./text";
import { marksLabel, type RenderItem } from "./types";

export const AI_TAG = "AI-made question";
export const AI_CHECK_NOTE = "AI-made: check it before you use it.";

/** Left edge of the stem and parts: leaves room for the question number. */
export const AI_INDENT = 30;
/** Room kept at the right edge for the [marks] label. */
const MARKS_ROOM = 34;
const BODY = { size: 10.5, leading: 14.5 };
const LINE = { leading: 21 };
const MAX_STEM = 3000;
const MAX_PART = 1500;
const MAX_ENTRY = 1500;
const MAX_ANSWER_LINES = 8;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const clean = (v: unknown, max: number): string => (typeof v === "string" ? cleanSolutionText(v).slice(0, max).trim() : "");
const whole = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

export type AiPart = { label: string; text: string; marks: number };
export type AiEntry = { part: string | null; text: string };
export type AiSchemeEntry = AiEntry & { marks: number };
export type AiItem = {
  stem: string;
  parts: AiPart[];
  /** Marks the parts add up to (or 0 with no parts). */
  partTotal: number;
  answers: AiEntry[];
  scheme: AiSchemeEntry[];
  basedOn: string | null;
};

/** The usable part of an item's AI question, or null when there is nothing to print. Never throws. */
export function readAiItem(item: Pick<RenderItem, "ai">): AiItem | null {
  try {
    const ai = item.ai;
    if (!ai || !isObj(ai) || !isObj(ai.content)) return null;
    const c = ai.content;
    const stem = clean(c.stem, MAX_STEM);
    const rawParts = Array.isArray(c.parts) ? c.parts.filter(isObj).slice(0, 12) : [];
    const parts = rawParts
      .map((p, i) => ({ label: clean(p.label, 12) || String.fromCharCode(97 + i), text: clean(p.text, MAX_PART), marks: whole(p.marks) }))
      .filter((p) => p.text);
    if (!stem && parts.length === 0) return null;
    const entries = (raw: unknown): Obj[] => (isObj(raw) && Array.isArray(raw.entries) ? raw.entries.filter(isObj).slice(0, 40) : []);
    const part = (v: unknown) => clean(v, 12).replace(/^\(|\)$/g, "").toLowerCase() || null;
    return {
      stem,
      parts,
      partTotal: parts.reduce((a, p) => a + p.marks, 0),
      answers: entries(ai.answers).map((e) => ({ part: part(e.part), text: clean(e.text, MAX_ENTRY) })).filter((e) => e.text),
      scheme: entries(ai.mark_scheme).map((e) => ({ part: part(e.part), text: clean(e.text, MAX_ENTRY), marks: whole(e.marks) })).filter((e) => e.text),
      basedOn: clean(c.based_on, 120) || null,
    };
  } catch {
    return null;
  }
}

/** Options A to D on their own lines: a multiple choice question has no answer lines, and its key is a letter. */
export function isMultipleChoice(a: Pick<AiItem, "stem" | "parts">): boolean {
  return a.parts.length === 0 && ["A", "B", "C", "D"].every((l) => new RegExp(`^\\s*${l}[\\s.)]`, "m").test(a.stem));
}

/** The letter of a multiple choice AI question, or null. */
export function aiMcqKey(item: Pick<RenderItem, "ai">): string | null {
  const a = readAiItem(item);
  if (!a || !isMultipleChoice(a)) return null;
  const letter = a.answers[0]?.text.trim().match(/^\(?([A-D])\b/i)?.[1];
  return letter ? letter.toUpperCase() : null;
}

/** How many answer lines a part or a whole question gets: one per mark, from 1 to 8. */
export function answerLineCount(marks: number): number {
  return Math.min(MAX_ANSWER_LINES, Math.max(1, marks));
}

/** What the sources list says about an AI question. */
export function aiSourceLine(item: Pick<RenderItem, "ai">): string {
  const a = readAiItem(item);
  return a?.basedOn ? `AI-made, based on ${a.basedOn}` : "AI-made";
}

/** An AnswerLine of an AI question: `lab` = the text starts with a "(a)" label drawn in bold; `right` = drawn flush right (the tag). */
export type QLine = AnswerLine & { lab?: boolean; right?: boolean };
type Push = (text: string, o: Omit<QLine, "text">) => void;

function pusher(out: QLine[], measure: Measure, width: number): Push {
  return (text, o) => {
    const room = Math.max(40, width - o.indent - (o.marks !== undefined ? MARKS_ROOM : 0));
    const lines = wrapText(toWinAnsi(text), room, (t) => measure(o.font, o.size, t));
    lines.forEach((l, i) => {
      // [marks] and the question number belong to one line of the group: marks to its last, the number to its first
      const last = i === lines.length - 1;
      const { marks, num, lab, ...rest } = o;
      out.push({ ...rest, text: l, ...(last && marks !== undefined ? { marks } : {}), ...(i === 0 && num !== undefined ? { num } : {}), ...(i === 0 && lab ? { lab } : {}) });
    });
  };
}

/**
 * The question as printed on the paper: tag, number and stem, then each part with its marks and answer lines.
 * `number` is the question's place in the paper; `marks` the effective marks (a teacher's re-mark included).
 */
export function buildAiQuestionLines(item: RenderItem, opts: { number: number; width: number }, measure: Measure): QLine[] {
  const a = readAiItem(item);
  const out: QLine[] = [];
  const push = pusher(out, measure, opts.width);

  if (!a) {
    push("This question couldn't be loaded. Please download the paper again.", { font: "italic", size: 10, leading: 16, indent: AI_INDENT, grey: true, num: String(opts.number), block: "question" });
    return out;
  }
  const mcq = isMultipleChoice(a);
  const base = { block: "question" as const };

  push(AI_TAG, { font: "bold", size: 6.5, leading: 12, indent: 0, tag: true, right: true, keepNext: true, ...base });
  if (a.stem) {
    const lines = a.stem.split("\n");
    lines.forEach((para, i) => {
      const lastPara = i === lines.length - 1;
      push(para || " ", {
        font: "regular",
        size: BODY.size,
        leading: BODY.leading,
        indent: AI_INDENT + (mcq && /^\s*[A-D][\s.)]/.test(para) ? 14 : 0),
        keepNext: i === 0 || mcq || (lastPara && a.parts.length > 0),
        ...(i === 0 ? { num: String(opts.number) } : {}),
        ...(lastPara && a.parts.length === 0 ? { marks: item.marks } : {}),
        ...base,
      });
    });
  }

  a.parts.forEach((p, i) => {
    push(`(${p.label}) ${p.text}`, {
      font: "regular",
      size: BODY.size,
      leading: BODY.leading,
      indent: AI_INDENT,
      marks: p.marks,
      keepNext: true,
      lab: true,
      ...(i === 0 && !a.stem ? { num: String(opts.number) } : {}),
      ...base,
    });
    for (let k = 0; k < answerLineCount(p.marks); k++) {
      out.push({ text: "", font: "regular", size: BODY.size, leading: LINE.leading, indent: AI_INDENT + 14, rule: true, keepNext: k < 1, ...base });
    }
  });
  // The teacher changed the marks: the parts still show the generated ones, so say what the question is worth now.
  if (a.parts.length > 0 && item.marks !== a.partTotal) {
    push("Total for this question", { font: "italic", size: 9, leading: 13, indent: AI_INDENT, marks: item.marks, grey: true, ...base });
  }
  if (a.parts.length === 0 && !mcq) {
    for (let k = 0; k < answerLineCount(item.marks); k++) {
      out.push({ text: "", font: "regular", size: BODY.size, leading: LINE.leading, indent: AI_INDENT, rule: true, keepNext: k < 1, ...base });
    }
  }
  // A little air under the question, so the teacher copy's shaded block never touches its last line.
  out.push({ text: "", font: "regular", size: 1, leading: mcq ? 4 : 8, indent: 0, spacer: true, ...base });
  if (out.length > 0) out[out.length - 1]!.keepNext = false;
  return out;
}

/**
 * The answer / mark scheme block of an AI question (teacher copy, or the standalone mark scheme), plus the AI worked
 * solution on the teacher copy. Both are marked as AI-made, because the board did not write them.
 */
export function buildAiAnswerLines(item: RenderItem, opts: { number: number; mode: "teacher" | "markscheme"; width: number }, measure: Measure): AnswerLine[] {
  const a = readAiItem(item);
  const out: AnswerLine[] = [];
  const push: Push = pusher(out, measure, opts.width);
  const teacher = opts.mode === "teacher";

  if (teacher) push(`Answer / mark scheme \u00b7 Question ${opts.number} \u00b7 ${marksLabel(item.marks)}`, { font: "bold", size: 10.5, leading: 17, indent: 0, keepNext: true, heading: true });
  else push(`Question ${opts.number} [${marksLabel(item.marks)}]`, { font: "bold", size: 12, leading: 20, indent: 0, keepNext: true, heading: true });
  push(AI_CHECK_NOTE, { font: "italic", size: 9, leading: 12, indent: 0, keepNext: true, grey: true });

  if (!a) {
    push("Mark scheme not available for this question.", { font: "italic", size: 9.5, leading: 12.5, indent: 0, grey: true });
  } else {
    const keys = [...new Set<string | null>([null, ...a.parts.map((p) => p.label)])];
    const labelOf = new Map(a.parts.map((p) => [p.label.toLowerCase(), p]));
    const multi = a.parts.length > 0;
    let any = false;
    for (const key of keys) {
      const answers = a.answers.filter((e) => (e.part ?? null) === (key ? key.toLowerCase() : null));
      const schemes = a.scheme.filter((e) => (e.part ?? null) === (key ? key.toLowerCase() : null));
      if (answers.length === 0 && schemes.length === 0) continue;
      any = true;
      const part = key ? labelOf.get(key.toLowerCase()) : undefined;
      const hasHeading = multi && key !== null;
      if (hasHeading) push(`(${key}) [${marksLabel(part?.marks ?? schemes.reduce((n, s) => n + s.marks, 0))}]`, { font: "bold", size: 10, leading: 15, indent: 0, keepNext: true });
      const indent = hasHeading ? 10 : 0;
      for (const e of answers) push(`Answer: ${e.text}`, { font: "bold", size: 9.5, leading: 13.5, indent });
      for (const s of schemes) for (const para of s.text.split("\n")) if (para.trim()) push(para, { font: "regular", size: 9.5, leading: 12.5, indent });
    }
    if (!any) push("Mark scheme not available for this question.", { font: "italic", size: 9.5, leading: 12.5, indent: 0, grey: true });
  }
  if (out.length > 0) out[out.length - 1]!.keepNext = false;

  // The AI worked solution (teacher copy only), drawn like the one for past-paper questions.
  if (teacher) {
    const ws = (item.ai as { worked_solution?: unknown } | null | undefined)?.worked_solution;
    if (ws) {
      out.push(...buildSolutionLines({ ...item, solution: ws as RenderItem["solution"], question_number: null }, { width: opts.width }, measure));
    }
  }
  return out;
}
