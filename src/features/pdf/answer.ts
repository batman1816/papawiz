/**
 * The "Answer / mark scheme" block of a question as wrapped text lines. Pure: the renderer passes
 * a text measure and draws the lines; the layout only needs their heights.
 */
import { contentToText, toWinAnsi, wrapText } from "./text";
import { isRemarked, marksLabel, type RenderItem } from "./types";

export type AnswerFont = "regular" | "bold" | "italic";

export type AnswerLine = {
  text: string;
  font: AnswerFont;
  size: number;
  leading: number;
  indent: number;
  grey?: boolean;
  /** Keep with the next line (headings). */
  keepNext?: boolean;
  /** The block heading. */
  heading?: boolean;
  /** Which shaded block the line belongs to. Absent: the mark scheme / answer block. "question" is an AI question's own text (ai-item.ts): never shaded. */
  block?: "solution" | "question";
  /** AI question lines: [marks] drawn at the right edge, a ruled answer line, the small "AI-made" tag, the question number at the left. */
  marks?: number;
  rule?: boolean;
  tag?: boolean;
  num?: string;
  /** Empty gap between two blocks: takes room, draws nothing, is not part of either block. */
  spacer?: boolean;
  /** A placeholder for a row of the ruled mark scheme table (scheme-draw.ts draws it): unit -1 is the header row. */
  scheme?: { unit: number };
};

export type AnswerOptions = {
  /** Question position in the paper (1-based). */
  number: number;
  /** teacher: board notes and re-mark line. markscheme: the student handout. */
  mode: "teacher" | "markscheme";
  /** Width available for text, before indent. */
  width: number;
  /** Safety valve for pathological mark schemes. */
  maxLines?: number;
};

export type Measure = (font: AnswerFont, size: number, text: string) => number;

const BODY = { size: 9.5, leading: 12.5 };
const SMALL = { size: 9, leading: 12 };

/** "(a)" from "5(a)" given the original question number "5". */
function partLabel(label: string | null, original: string | null): string {
  if (!label) return "";
  const l = label.trim();
  if (original && l.startsWith(original)) return l.slice(original.length).trim();
  return l;
}

type Group = { key: string | null; answers: string[]; schemes: Array<{ text: string; guidance: string; marks: number | null }> };

function guidanceText(g: unknown): string {
  if (typeof g === "string") return g.trim();
  return contentToText(g);
}

/** Mark scheme and answers of one item, grouped by part (whole-question entries first). */
export function groupByPart(item: RenderItem): Group[] {
  const order = new Map(item.parts.map((p, i) => [p.id, i]));
  const groups = new Map<string | null, Group>();
  const get = (key: string | null) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, answers: [], schemes: [] }));
    return g;
  };
  for (const a of item.answers) {
    const v = a.value?.trim();
    if (v) get(a.part_id ?? null).answers.push(v);
  }
  for (const m of item.mark_scheme) {
    const text = contentToText(m.content);
    const guidance = guidanceText(m.guidance);
    if (text || guidance) get(m.part_id ?? null).schemes.push({ text, guidance, marks: typeof m.marks === "number" ? m.marks : null });
  }
  const rank = (k: string | null) => (k === null ? -1 : (order.get(k) ?? 1e6));
  return [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key));
}

export function buildAnswerLines(item: RenderItem, opts: AnswerOptions, measure: Measure): AnswerLine[] {
  const out: AnswerLine[] = [];
  const cap = opts.maxLines ?? 220;
  const remarked = isRemarked(item);
  const labels = new Map(item.parts.map((p) => [p.id, partLabel(p.label, item.question_number)]));
  const partMarks = new Map(item.parts.map((p) => [p.id, p.marks]));

  const push = (text: string, o: Omit<AnswerLine, "text">) => {
    const font = o.font;
    for (const l of wrapText(toWinAnsi(text), Math.max(40, opts.width - o.indent), (t) => measure(font, o.size, t))) {
      out.push({ ...o, text: l });
    }
  };

  if (opts.mode === "teacher") {
    push(`Answer / mark scheme \u00b7 Question ${opts.number} \u00b7 ${marksLabel(item.marks)}`, { font: "bold", size: 10.5, leading: 17, indent: 0, keepNext: true, heading: true });
    if (remarked) {
      push(`Re-marked: board mark ${item.natural_marks}, set to ${item.marks_override}. The mark scheme below is the board's original.`, { font: "italic", size: SMALL.size, leading: SMALL.leading + 1, indent: 0, keepNext: true });
    }
  } else {
    push(`Question ${opts.number} [${marksLabel(item.marks)}]`, { font: "bold", size: 12, leading: 20, indent: 0, keepNext: true, heading: true });
  }

  const groups = groupByPart(item);
  const showPartMarks = opts.mode === "teacher" || !remarked;
  const multi = groups.length > 1 || (groups[0] && groups[0].key !== null);

  for (const g of groups) {
    const label = g.key ? (labels.get(g.key) ?? "") : "";
    const schemeMarks = g.schemes.reduce((a, s) => a + (s.marks ?? 0), 0);
    const marks = g.schemes.some((s) => s.marks !== null) ? schemeMarks : g.key ? (partMarks.get(g.key) ?? null) : null;
    const hasHeading = multi && g.key !== null && (label !== "" || (showPartMarks && marks !== null));
    if (hasHeading) {
      const text = `${label || "Part"}${showPartMarks && marks !== null ? ` [${marksLabel(marks)}]` : ""}`;
      push(text, { font: "bold", size: 10, leading: 15, indent: 0, keepNext: true });
    }
    const indent = hasHeading ? 10 : 0;
    for (const a of g.answers) push(`Answer: ${a}`, { font: "bold", size: BODY.size, leading: BODY.leading + 1, indent });
    for (const s of g.schemes) {
      if (s.text) {
        for (const para of s.text.split("\n")) if (para.trim()) push(para, { font: "regular", size: BODY.size, leading: BODY.leading, indent });
      }
      if (s.guidance) push(`Guidance: ${s.guidance.replace(/\s*\n\s*/g, " ")}`, { font: "italic", size: SMALL.size, leading: SMALL.leading, indent, grey: true });
    }
  }

  if (groups.length === 0) push("Mark scheme not available for this question.", { font: "italic", size: BODY.size, leading: BODY.leading, indent: 0, grey: true });

  if (out.length > cap) {
    out.length = cap;
    out.push({ text: "(mark scheme shortened: too long to print in full)", font: "italic", size: SMALL.size, leading: SMALL.leading, indent: 0, grey: true });
  }
  // The last line never "keeps with next".
  if (out.length > 0) out[out.length - 1]!.keepNext = false;
  return out;
}
