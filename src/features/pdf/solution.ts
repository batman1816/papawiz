/**
 * The "Worked solution (AI-generated)" block of a teacher-copy question as wrapped text lines.
 * Pure, like answer.ts. The solution arrives from the database as untrusted JSON, so everything is
 * validated and sanitised here: nothing is drawn unless there is at least one usable step or answer.
 */
import type { AnswerLine, Measure } from "./answer";
import { texToText, toWinAnsi, wrapText } from "./text";
import type { RenderItem, RenderSolution } from "./types";

export const SOLUTION_HEADING = "Worked solution (AI-generated, check before use)";

const MAX_ENTRIES = 60;
const MAX_TEXT_CHARS = 1200;
const MAX_NOTES_CHARS = 1500;
const MAX_LINES = 100;
const BODY = { size: 9.5, leading: 12.5 };
const SMALL = { size: 9, leading: 12 };
/** Gap between the mark scheme block and the solution block (their shaded boxes each add 4pt). */
const GAP = 14;

type Entry = { part: string | null; text: string };
export type CleanSolution = { steps: Entry[]; final: Entry[]; notes: string };

/** AI maths text to something the standard fonts can draw (see also toWinAnsi's symbol table). */
export function cleanSolutionText(input: string): string {
  let s = input.trim();
  if (/\\[A-Za-z]/.test(s) || s.includes("$")) s = texToText(s.replace(/\$/g, ""));
  // sqrt sign: the font has none. sqrt(x) for a bracket or a plain run, else just "sqrt".
  s = s.replace(/\u221a\s*\(([^()]*)\)/g, "sqrt($1)").replace(/\u221a\s*([A-Za-z0-9.]+)/g, "sqrt($1)");
  // pi next to a letter ("\u03c0r\u00b2") would read as "pir\u00b2".
  s = s.replace(/\u03c0(?=[A-Za-z])/g, "pi*");
  return s.replace(/[ \t]+/g, " ");
}

/** "a" -> "(a)", "7(a)" with question number "7" -> "(a)"; null / empty stay null. */
export function solutionPartLabel(part: unknown, questionNumber: string | null): string | null {
  if (typeof part !== "string") return null;
  let p = part.trim();
  if (!p) return null;
  if (questionNumber && p.startsWith(questionNumber) && p.length > questionNumber.length) p = p.slice(questionNumber.length).trim();
  if (/^[A-Za-z]{1,4}$/.test(p) || /^\d{1,2}$/.test(p)) return `(${p})`;
  return p.slice(0, 24);
}

function entries(list: unknown, questionNumber: string | null): Entry[] {
  if (!Array.isArray(list)) return [];
  const out: Entry[] = [];
  for (const e of list) {
    if (out.length >= MAX_ENTRIES) break;
    if (typeof e === "string") {
      const text = cleanSolutionText(e).slice(0, MAX_TEXT_CHARS);
      if (text) out.push({ part: null, text });
      continue;
    }
    if (typeof e !== "object" || e === null) continue;
    const raw = (e as { text?: unknown }).text;
    if (typeof raw !== "string") continue;
    const text = cleanSolutionText(raw).slice(0, MAX_TEXT_CHARS);
    if (text) out.push({ part: solutionPartLabel((e as { part?: unknown }).part, questionNumber), text });
  }
  return out;
}

/** The usable part of an item's solution, or null when there is nothing worth drawing. Never throws. */
export function readSolution(item: Pick<RenderItem, "solution" | "question_number">): CleanSolution | null {
  try {
    const sol = item.solution as RenderSolution | null | undefined;
    if (!sol || typeof sol !== "object") return null;
    const steps = entries(sol.steps, item.question_number);
    const final = entries(sol.final, item.question_number);
    if (steps.length === 0 && final.length === 0) return null;
    const notes = typeof sol.notes === "string" ? cleanSolutionText(sol.notes).slice(0, MAX_NOTES_CHARS) : "";
    return { steps, final, notes };
  } catch {
    return null;
  }
}

/** Lines of the worked-solution block (starting with a spacer), or [] when the item has no solution. */
export function buildSolutionLines(item: RenderItem, opts: { width: number; maxLines?: number }, measure: Measure): AnswerLine[] {
  const sol = readSolution(item);
  if (!sol) return [];
  const cap = opts.maxLines ?? MAX_LINES;
  const out: AnswerLine[] = [];

  const push = (text: string, o: Omit<AnswerLine, "text" | "block">) => {
    const font = o.font;
    for (const l of wrapText(toWinAnsi(text), Math.max(40, opts.width - o.indent), (t) => measure(font, o.size, t))) {
      out.push({ ...o, text: l, block: "solution" });
    }
  };

  out.push({ text: "", font: "regular", size: 1, leading: GAP, indent: 0, spacer: true, keepNext: true });
  push(SOLUTION_HEADING, { font: "bold", size: 10.5, leading: 17, indent: 0, keepNext: true, heading: true });

  // Part labels are bold lines; their text sits indented underneath. Without parts: plain lines.
  const section = (list: Entry[], numbered: boolean) => {
    let last: string | null | undefined;
    let n = 0;
    for (const e of list) {
      if (e.part !== last) {
        last = e.part;
        n = 0;
        if (e.part) push(e.part, { font: "bold", size: 10, leading: 15, indent: 0, keepNext: true });
      }
      n += 1;
      const indent = e.part ? 10 : 0;
      const lead = numbered ? `${n}. ` : "";
      for (const [i, para] of e.text.split("\n").filter((p) => p.trim()).entries()) {
        push(i === 0 ? `${lead}${para}` : para, { font: "regular", size: BODY.size, leading: BODY.leading, indent: indent + (i > 0 && numbered ? 12 : 0) });
      }
    }
  };

  section(sol.steps, sol.steps.length > 1 || sol.steps.some((s) => s.part));
  if (sol.final.length > 0) {
    push(sol.final.length > 1 ? "Final answers" : "Final answer", { font: "bold", size: 10, leading: 17, indent: 0, keepNext: true });
    // Final answers are bold so they stand out from the working.
    for (const e of sol.final) {
      push(`${e.part ? `${e.part} ` : ""}${e.text}`, { font: "bold", size: BODY.size, leading: BODY.leading + 1, indent: e.part ? 10 : 0 });
    }
  }
  if (sol.notes) {
    push(`Notes: ${sol.notes.replace(/\s*\n\s*/g, " ")}`, { font: "italic", size: SMALL.size, leading: SMALL.leading, indent: 0, grey: true });
  }

  // Cap like the mark scheme does (index 0 is the spacer, which always stays).
  if (out.length > cap) {
    out.length = cap;
    out.push({ text: "(solution shortened: too long to print)", font: "italic", size: SMALL.size, leading: SMALL.leading, indent: 0, grey: true, block: "solution" });
  }
  // The last line never "keeps with next".
  out[out.length - 1]!.keepNext = false;
  return out;
}
