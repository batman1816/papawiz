import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mkdirSync, writeFileSync } from "node:fs";
import { aiMcqKey, aiSourceLine, answerLineCount, buildAiAnswerLines, buildAiQuestionLines, isMultipleChoice, readAiItem } from "../ai-item";
import { buildPaperPdf } from "../render";
import type { Measure } from "../answer";
import type { RenderData, RenderItem } from "../types";

const measure: Measure = (_f, size, t) => t.length * size * 0.5;

const content = (over: Record<string, unknown> = {}) => ({
  v: 1,
  stem: "A farmer fences a field shaped like a right-angled triangle with sides 9 m, 12 m and 15 m.",
  parts: [
    { label: "a", text: "Show that the triangle is right-angled.", marks: 2 },
    { label: "b", text: "Calculate the area of the field in m².", marks: 3 },
  ],
  based_on: "0580 · May/Jun 2023 · paper 4 · Q5",
  ...over,
});

function aiItem(n: number, c: unknown = content(), extra: Partial<RenderItem> = {}, ai: Record<string, unknown> = {}): RenderItem {
  return {
    position: n,
    question_id: null,
    ai_question_id: `00000000-0000-0000-0000-0000000000a${n}`,
    ai: {
      id: `00000000-0000-0000-0000-0000000000a${n}`,
      content: c,
      answers: { v: 1, entries: [{ part: "a", text: "81 + 144 = 225 = 15²" }, { part: "b", text: "54 m²" }] },
      mark_scheme: {
        v: 1,
        entries: [
          { part: "a", text: "M1 for 81 + 144\nA1 for 225 = 15²", marks: 2 },
          { part: "b", text: "M1 for ½ × 9 × 12; A1 for 54", marks: 3 },
        ],
      },
      worked_solution: { v: 1, steps: [{ part: "a", text: "9² + 12² = 225" }], final: [{ part: "a", text: "right-angled" }, { part: "b", text: "54 m²" }] },
      validation_status: "passed",
      source_question_id: null,
      ...ai,
    },
    part_ids: null,
    marks: 5,
    natural_marks: 5,
    marks_override: null,
    locked: false,
    question_number: null,
    source: null,
    type: null,
    difficulty: null,
    assets: [],
    parts: [],
    mark_scheme: [],
    answers: [],
    ...extra,
  };
}

function data(items: RenderItem[], kind: "exam" | "worksheet" = "exam"): RenderData {
  return {
    paper: {
      id: "11111111-1111-1111-1111-111111111111",
      title: "AI practice ≤ π",
      status: "draft",
      kind,
      total_marks: items.reduce((a, i) => a + i.marks, 0),
      target_marks: 40,
      duration_minutes: 45,
      instructions: null,
      created_at: "2026-12-20T10:00:00Z",
      user_id: "22222222-2222-2222-2222-222222222222",
      request: {},
    },
    syllabus: { code: "0580", title: "Mathematics", subject: "Mathematics", qualification: "Cambridge IGCSE", board: "Cambridge International", board_short: "Cambridge", version: "2025-2027" },
    items,
  };
}

async function fixtureCrop(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const page = doc.addPage([485, 240]);
  page.drawText("(a) Work out the value of x.   [3]", { x: 2, y: 226, size: 11, font });
  page.drawRectangle({ x: 0, y: 0, width: 485, height: 240, borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
  return doc.save();
}

const pastItem = (): RenderItem => ({
  position: 1,
  question_id: "00000000-0000-0000-0000-000000000001",
  part_ids: null,
  marks: 3,
  natural_marks: 3,
  marks_override: null,
  locked: false,
  question_number: "5",
  source: { year: 2023, series: "May/Jun", paper: "4", variant: "2", component: "42" },
  type: "structured",
  difficulty: "medium",
  assets: [{ path: "qa/x.pdf", kind: "page_crop", mime: "application/pdf", part_id: null, page: 5, bbox: null, width: 485, height: 240, meta: { number_x_pt: 49.6, segments: [{ page: 5, bbox: [72, 60, 557, 300], w_pt: 485, h_pt: 240 }] } }],
  parts: [{ id: "p1", label: "5(a)", marks: 3, parent_id: null }],
  mark_scheme: [{ part_id: "p1", content: { v: 1, blocks: [{ type: "paragraph", inlines: [{ type: "text", text: "x = 7 cao" }] }] }, marks: 3, guidance: null }],
  answers: [],
});

describe("readAiItem", () => {
  it("reads stem, parts, answers, scheme and the source label", () => {
    const a = readAiItem(aiItem(1))!;
    expect(a.stem).toMatch(/^A farmer/);
    expect(a.parts.map((p) => [p.label, p.marks])).toEqual([["a", 2], ["b", 3]]);
    expect(a.partTotal).toBe(5);
    expect(a.answers[1]).toEqual({ part: "b", text: "54 m²" });
    expect(a.scheme).toHaveLength(2);
    expect(a.basedOn).toBe("0580 · May/Jun 2023 · paper 4 · Q5");
  });
  it("survives garbage", () => {
    const bad = (ai: unknown) => readAiItem({ ai } as Pick<RenderItem, "ai">);
    expect(bad(null)).toBeNull();
    expect(bad({ content: "text" })).toBeNull();
    expect(bad({ content: { stem: 5, parts: "x" } })).toBeNull();
    expect(bad({ content: { stem: "ok", parts: [null, 4, { text: 7 }] }, answers: 3, mark_scheme: { entries: "no" } })?.parts).toEqual([]);
  });
  it("cleans LaTeX and dollar signs the model slipped in", () => {
    const a = readAiItem(aiItem(1, content({ stem: "Find $\\frac{3}{4}$ of 20." })))!;
    expect(a.stem).toBe("Find 3/4 of 20.");
  });
});

describe("question lines", () => {
  it("number on the first stem line, tag first, marks on the last line of each part, answer lines by marks", () => {
    const lines = buildAiQuestionLines(aiItem(1), { number: 3, width: 520 }, measure);
    expect(lines[0]).toMatchObject({ tag: true, text: "AI-made question" });
    expect(lines[1]).toMatchObject({ num: "3" });
    expect(lines.filter((l) => l.num)).toHaveLength(1);
    const partA = lines.findIndex((l) => l.text.startsWith("(a)"));
    expect(lines[partA]).toMatchObject({ marks: 2 });
    expect(lines.filter((l) => l.rule)).toHaveLength(2 + 3);
    expect(lines.every((l) => l.block === "question")).toBe(true);
  });
  it("marks only on the last wrapped line of a part", () => {
    const long = content({ parts: [{ label: "a", text: "word ".repeat(80).trim(), marks: 4 }] });
    const lines = buildAiQuestionLines(aiItem(1, long, { marks: 4 }), { number: 1, width: 300 }, measure);
    const partLines = lines.filter((l) => !l.rule && !l.tag && !l.num && !l.spacer);
    expect(partLines.length).toBeGreaterThan(2);
    expect(partLines.filter((l) => l.marks !== undefined)).toHaveLength(1);
    expect(partLines.at(-1)!.marks).toBe(4);
  });
  it("a question with no parts gets its marks on the stem and lines by marks", () => {
    const lines = buildAiQuestionLines(aiItem(1, content({ parts: [] }), { marks: 3 }), { number: 2, width: 520 }, measure);
    expect(lines.filter((l) => l.marks !== undefined)).toHaveLength(1);
    expect(lines.filter((l) => l.rule)).toHaveLength(3);
  });
  it("multiple choice has no answer lines", () => {
    const mcq = content({ stem: "Which number is prime?\nA  21\nB  23\nC  27\nD  33", parts: [] });
    const item = aiItem(1, mcq, { marks: 1 }, { answers: { v: 1, entries: [{ part: null, text: "B" }] } });
    expect(isMultipleChoice(readAiItem(item)!)).toBe(true);
    expect(aiMcqKey(item)).toBe("B");
    expect(buildAiQuestionLines(item, { number: 1, width: 520 }, measure).filter((l) => l.rule)).toHaveLength(0);
  });
  it("says what a re-mark makes the question worth", () => {
    const lines = buildAiQuestionLines(aiItem(1, content(), { marks: 7, marks_override: 7 }), { number: 1, width: 520 }, measure);
    expect(lines.some((l) => l.text === "Total for this question" && l.marks === 7)).toBe(true);
  });
  it("an unreadable question prints a polite line, not nothing", () => {
    const lines = buildAiQuestionLines({ ...aiItem(1), ai: { content: 5 } }, { number: 1, width: 520 }, measure);
    expect(lines[0]!.text).toMatch(/couldn't be loaded/);
  });
  it("answer lines are one per mark, 1 to 8", () => {
    expect([0, 1, 4, 20].map(answerLineCount)).toEqual([1, 1, 4, 8]);
  });
});

describe("answer lines", () => {
  it("teacher copy: heading, AI note, per-part answers and scheme, then the worked solution", () => {
    const text = buildAiAnswerLines(aiItem(1), { number: 3, mode: "teacher", width: 500 }, measure).map((l) => l.text);
    expect(text[0]).toMatch(/Question 3 · 5 marks/);
    expect(text.join("\n")).toMatch(/AI-made: check it before you use it/);
    expect(text.join("\n")).toMatch(/\(a\) \[2 marks\]/);
    expect(text.join("\n")).toMatch(/Answer: 54 m²/);
    expect(text.join("\n")).toMatch(/M1 for 81 \+ 144/);
    expect(text.join("\n")).toMatch(/Worked solution \(AI-generated/);
  });
  it("mark scheme copy has no worked solution", () => {
    const text = buildAiAnswerLines(aiItem(1), { number: 3, mode: "markscheme", width: 500 }, measure).map((l) => l.text).join("\n");
    expect(text).toMatch(/Question 3 \[5 marks\]/);
    expect(text).not.toMatch(/Worked solution/);
  });
  it("a question with no parts keeps its null-part answer", () => {
    const item = aiItem(1, content({ parts: [] }), { marks: 2 }, { answers: { v: 1, entries: [{ part: null, text: "56" }] }, mark_scheme: { v: 1, entries: [{ part: null, text: "A1 56", marks: 2 }] }, worked_solution: null });
    const text = buildAiAnswerLines(item, { number: 1, mode: "teacher", width: 500 }, measure).map((l) => l.text).join("\n");
    expect(text).toMatch(/Answer: 56/);
    expect(text).not.toMatch(/Worked solution/);
  });
  it("sources say AI-made, with or without a source", () => {
    expect(aiSourceLine(aiItem(1))).toBe("AI-made, based on 0580 · May/Jun 2023 · paper 4 · Q5");
    expect(aiSourceLine(aiItem(1, content({ based_on: undefined })))).toBe("AI-made");
  });
});

describe("buildPaperPdf with AI questions", () => {
  const long = content({
    stem: Array.from({ length: 40 }, (_, i) => `Sentence ${i + 1} about a field with √2 π ≤ 3 ≥ 1 α β θ and the numbers 12.5, 3/4 and 10² → ✓ বাংলা 😀.`).join(" "),
  });
  const mcq = aiItem(4, content({ stem: "Which number is prime?\nA  21\nB  23\nC  27\nD  33", parts: [] }), { marks: 1 }, { answers: { v: 1, entries: [{ part: null, text: "B" }] }, mark_scheme: { v: 1, entries: [{ part: null, text: "B1 for B", marks: 1 }] }, worked_solution: null });
  const items = (): RenderItem[] => [
    pastItem(),
    aiItem(2),
    aiItem(3, content({ parts: [] }), { marks: 4 }, { answers: { v: 1, entries: [{ part: null, text: "56" }] }, mark_scheme: { v: 1, entries: [{ part: null, text: "M1 7 × 8\nA1 56", marks: 4 }] } }),
    mcq,
    aiItem(5, long, { marks: 7, natural_marks: 5, marks_override: 7 }),
  ].map((it, i) => ({ ...it, position: i + 1 }));

  it("draws student, teacher and mark scheme copies for exams and worksheets without crashing", async () => {
    const crop = await fixtureCrop();
    for (const kind of ["exam", "worksheet"] as const) {
      const d = data(items(), kind);
      const crops = d.items.map((i) => (i.question_id ? crop : null));
      const counts: Record<string, number> = {};
      for (const copy of ["student", "teacher", "markscheme"] as const) {
        const bytes = await buildPaperPdf(d, { watermark: copy === "student", institution: null, copy, crops });
        const doc = await PDFDocument.load(bytes);
        counts[copy] = doc.getPageCount();
        expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
        if (process.env.AIQ_SAMPLE_DIR) {
          mkdirSync(process.env.AIQ_SAMPLE_DIR, { recursive: true });
          writeFileSync(`${process.env.AIQ_SAMPLE_DIR}/${kind}-${copy}.pdf`, bytes);
        }
      }
      expect(counts.teacher).toBeGreaterThan(counts.student!);
    }
  });

  it("an AI question is never a placeholder and a paper of only AI questions works", async () => {
    const d = data([aiItem(1)]);
    const bytes = await buildPaperPdf(d, { watermark: false, institution: null, copy: "student", crops: [null] });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2); // cover + one question page
  });

  it("long AI questions flow onto more pages", async () => {
    const one = await PDFDocument.load(await buildPaperPdf(data([aiItem(1)]), { watermark: false, institution: null, copy: "student", crops: [null] }));
    const many = await PDFDocument.load(await buildPaperPdf(data([1, 2, 3, 4].map((n) => aiItem(n, long, { marks: 5 }))), { watermark: false, institution: null, copy: "student", crops: [null] }));
    expect(many.getPageCount()).toBeGreaterThan(one.getPageCount());
  });
});
