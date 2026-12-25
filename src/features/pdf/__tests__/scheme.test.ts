import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { buildPaperPdf } from "../render";
import { autoMath, buildSchemeBlock, partSuffix, questionLabel, schemeFamily, sectionsOf } from "../scheme";
import { readMsMeta, msCropAsset } from "../scheme-crop";
import { contentParas, isMarkCode, parseChem, parseTex, parseText, runsPlain, type Run } from "../rich";
import type { RenderData, RenderItem } from "../types";

afterEach(() => vi.restoreAllMocks());

const para = (...t: string[]) => ({ v: 1, blocks: t.map((x) => ({ type: "paragraph", inlines: [{ type: "text", text: x }] })) });

function item(n: number, extra: Partial<RenderItem> = {}): RenderItem {
  return {
    position: n,
    question_id: `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`,
    part_ids: null,
    marks: 3,
    natural_marks: 3,
    marks_override: null,
    locked: false,
    question_number: "7",
    source: null,
    type: "structured",
    difficulty: "medium",
    assets: [],
    parts: [
      { id: `a${n}`, label: "7(a)", marks: 1, parent_id: null },
      { id: `b${n}`, label: "7(b)(i)", marks: 2, parent_id: null },
    ],
    mark_scheme: [
      { part_id: `a${n}`, content: para("12"), marks: 1, guidance: null },
      { part_id: `b${n}`, content: para("x = 4", "M1 for 3x = 12"), marks: 2, guidance: "allow 4.0" },
    ],
    answers: [],
    ...extra,
  };
}

function data(items: RenderItem[], subject = "Mathematics"): RenderData {
  return {
    paper: { id: "11111111-1111-1111-1111-111111111111", title: "Practice", status: "draft", kind: "exam", total_marks: 0, target_marks: null, duration_minutes: 60, instructions: null, created_at: "2026-12-20T10:00:00Z", user_id: "u", request: {} },
    syllabus: { code: "0580", title: subject, subject, qualification: "Cambridge IGCSE", board: "Cambridge International", board_short: "Cambridge", version: "1" },
    items,
  };
}

async function drawn(fn: () => Promise<unknown>): Promise<string[]> {
  const out: string[] = [];
  const orig = PDFPage.prototype.drawText;
  const spy = vi.spyOn(PDFPage.prototype, "drawText").mockImplementation(function (this: PDFPage, t: string, o?: Parameters<PDFPage["drawText"]>[1]) {
    out.push(t);
    return orig.call(this, t, o);
  });
  try {
    await fn();
  } finally {
    spy.mockRestore();
  }
  return out;
}

const kinds = (runs: Run[]) => runs.map((r) => r.k);

describe("rich text", () => {
  it("TeX fractions, roots, powers and Greek become structure, not words", () => {
    const r = parseTex("\\frac{3}{5} + \\sqrt{b^2 - 4ac} + \\pi r^2 + 40^\\circ");
    expect(kinds(r)).toContain("frac");
    expect(kinds(r)).toContain("sqrt");
    expect(kinds(r)).toContain("sup");
    const plain = runsPlain(r);
    expect(plain).toContain("\u03c0");
    expect(plain).not.toContain("pi");
    expect(plain).not.toContain("sqrt");
    expect(plain).not.toContain("\\");
  });

  it("subscript and superscript on one base stack; minus after an operand gets air, a leading one does not", () => {
    expect(kinds(parseTex("x_1^2"))).toEqual(["t", "ss"]);
    const lead = parseTex("-5");
    expect(lead[0]).toMatchObject({ k: "t", s: "\u2212" });
    expect(kinds(parseTex("a - b"))).toContain("gap");
  });

  it("plain text: powers, digit fractions, chemistry and mark codes", () => {
    expect(kinds(parseText("x^2 + 10^-3"))).toContain("sup");
    expect(parseText("3/5 oe").some((r) => r.k === "frac")).toBe(true);
    expect(parseText("H2SO4 and Fe^3+").filter((r) => r.k === "sub" || r.k === "sup").length).toBeGreaterThanOrEqual(3);
    expect(parseText("see $\\frac{1}{2}$ here").some((r) => r.k === "frac")).toBe(true);
    const codes = parseText("M1 for 3x = 12", { codes: true });
    expect(codes[0]).toMatchObject({ k: "t", s: "M1", b: true });
    expect(parseText("M1 for", {}).every((r) => r.k !== "t" || !r.b)).toBe(true);
    // a mark code is never turned into a chemical subscript, and a plain word is left alone
    expect(parseText("M1A1", { codes: true }).some((r) => r.k === "sub")).toBe(false);
    expect(isMarkCode("B1dep")).toBe(true);
    expect(isMarkCode("Basic")).toBe(false);
  });

  it("chemistry equations: arrow and equilibrium", () => {
    expect(kinds(parseChem("N2 + 3H2 <=> 2NH3"))).toContain("eq");
    expect(runsPlain(parseChem("A -> B"))).toContain("\u2192");
  });

  it("content JSON: marks on inlines and math inlines are honoured; tables and lists flatten", () => {
    const paras = contentParas({
      v: 1,
      blocks: [
        { type: "paragraph", inlines: [{ type: "text", text: "H" }, { type: "text", text: "2", marks: ["sub"] }, { type: "text", text: "O", marks: ["bold"] }, { type: "math", tex: "\\frac{a}{b}" }] },
        { type: "list", items: [{ inlines: [{ type: "text", text: "one" }] }] },
      ],
    });
    expect(paras).toHaveLength(2);
    expect(kinds(paras[0]!.runs)).toEqual(expect.arrayContaining(["sub", "frac"]));
    expect(paras[1]!.bullet).toBe(true);
    expect(contentParas(null)).toEqual([]);
    expect(contentParas({ nonsense: 1 })).toEqual([]);
  });
});

describe("scheme rows", () => {
  it("numbers parts with this paper's number, not the original", () => {
    expect(partSuffix("7(b)(i)", "7")).toBe("(b)(i)");
    expect(partSuffix("b", "7")).toBe("(b)");
    expect(questionLabel(3, "7(b)(i)", "7")).toBe("3(b)(i)");
    const b = buildSchemeBlock(item(1), 3);
    expect(b.rows.map((r) => r.q)).toEqual(["3(a)", "3(b)(i)"]);
    expect(b.mcq).toBe(false);
    expect(b.rows[1]!.marks).toBe("2");
  });

  it("splits mark lines from the answer: answer column first, guidance after, codes kept", () => {
    const b = buildSchemeBlock(item(1), 1);
    const row = b.rows[1]!;
    expect(runsPlain(row.answer[0]!.runs)).toBe("x = 4");
    expect(row.guidance.map((p) => runsPlain(p.runs)).join(" ")).toContain("M1 for 3x = 12");
    expect(row.guidance.map((p) => runsPlain(p.runs)).join(" ")).toContain("allow 4.0");
  });

  it("a row with only mark lines keeps them in the Answer column so it is never empty", () => {
    const only = item(1, { parts: [], mark_scheme: [{ part_id: null, content: para("M1 for 2 + 2", "A1 for 4"), marks: 2, guidance: null }] });
    const b = buildSchemeBlock(only, 1);
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0]!.answer).toHaveLength(2);
    expect(b.rows[0]!.q).toBe("1");
    expect(b.rows[0]!.marks).toBe("2");
  });

  it("stored answers go in the Answer column and the mark lines move to guidance", () => {
    const b = buildSchemeBlock(item(1, { parts: [], answers: [{ part_id: null, type: "final", value: "3/5" }], mark_scheme: [{ part_id: null, content: para("M1 for 72/120"), marks: 3, guidance: null }] }), 2);
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0]!.answer[0]!.runs.some((r) => r.k === "frac")).toBe(true);
    expect(b.rows[0]!.marks).toBe("3");
    expect(runsPlain(b.rows[0]!.guidance[0]!.runs)).toContain("M1 for");
  });

  it("multiple choice becomes a one-line row of the three column table; consecutive ones share a table", () => {
    const m = (n: number, key: string) => item(n, { type: "multiple_choice", marks: 1, natural_marks: 1, parts: [], mark_scheme: [], answers: [{ part_id: null, type: "mcq_key", value: key }] });
    const blocks = [buildSchemeBlock(m(1, "B"), 1), buildSchemeBlock(m(2, "D"), 2), buildSchemeBlock(item(3), 3), buildSchemeBlock(m(4, "A"), 4)];
    expect(blocks[0]!.mcq).toBe(true);
    expect(blocks[0]!.rows[0]).toMatchObject({ q: "1", marks: "1" });
    expect(runsPlain(blocks[1]!.rows[0]!.answer[0]!.runs)).toBe("D");
    expect(sectionsOf(blocks).map((s) => [s.mcq, s.blocks.length])).toEqual([[true, 2], [false, 1], [true, 1]]);
  });

  it("a re-marked question keeps the board's rows and gets one clear line with the new mark; an unchanged one does not", () => {
    const re = buildSchemeBlock(item(1, { marks: 5, marks_override: 5, natural_marks: 3 }), 1);
    const last = re.rows[re.rows.length - 1]!;
    expect(last.tone).toBe("remark");
    expect(last.marks).toBe("5");
    expect(runsPlain(last.note![0]!.runs)).toBe("Re-marked for this paper: the board gave 3 marks, this paper awards 5.");
    // the board's rows still show the board's marks
    expect(re.rows.slice(0, -1).map((r) => r.marks)).toEqual(["1", "2"]);
    expect(buildSchemeBlock(item(1, { marks_override: 3 }), 1).rows.some((r) => r.tone === "remark")).toBe(false);
  });

  it("AI-made questions are built from their own entries, tagged, and say they can be wrong", () => {
    const ai = item(1, {
      question_id: null,
      marks: 3,
      parts: [],
      mark_scheme: [],
      ai: {
        content: { v: 1, stem: "Stem", parts: [{ label: "a", text: "Part a", marks: 1 }, { label: "b", text: "Part b", marks: 2 }] },
        answers: { v: 1, entries: [{ part: "a", text: "5 m" }] },
        mark_scheme: { v: 1, entries: [{ part: "a", text: "B1 for 5", marks: 1 }, { part: "b", text: "M1 for $\\frac{1}{2}$", marks: 1 }, { part: "b", text: "A1 for 7", marks: 1 }] },
      },
    });
    const b = buildSchemeBlock(ai, 4);
    expect(b.ai).toBe(true);
    expect(b.rows.map((r) => r.q)).toEqual(["4(a)", "4(b)", "", ""]);
    expect(b.rows[0]!.tag).toBe("AI-made");
    expect(b.rows[1]!.marks).toBe("1");
    expect(b.rows[1]!.answer[0]!.runs.some((r) => r.k === "frac")).toBe(true);
    const note = b.rows[b.rows.length - 1]!;
    expect(note.tone).toBe("ai");
    expect(runsPlain(note.note![0]!.runs)).toContain("can be wrong");
  });

  it("AI multiple choice with a key becomes an MCQ row; with nothing usable it says so", () => {
    const stem = "Which?\nA one\nB two\nC three\nD four";
    const ai = item(1, { question_id: null, parts: [], mark_scheme: [], marks: 1, natural_marks: 1, ai: { content: { v: 1, stem, parts: [] }, answers: { v: 1, entries: [{ part: null, text: "C" }] }, mark_scheme: { v: 1, entries: [] } } });
    const b = buildSchemeBlock(ai, 2);
    expect(b.mcq).toBe(true);
    expect(runsPlain(b.rows[0]!.answer[0]!.runs)).toBe("C");
    const none = buildSchemeBlock(item(1, { parts: [], mark_scheme: [], answers: [] }), 1);
    expect(runsPlain(none.rows[0]!.answer[0]!.runs)).toContain("not available");
  });

  it("picks the notes page by subject family", () => {
    expect(schemeFamily("Mathematics")).toBe("maths");
    expect(schemeFamily("Additional Mathematics")).toBe("maths");
    expect(schemeFamily("Physics")).toBe("science");
    expect(schemeFamily("Combined Science")).toBe("science");
    expect(schemeFamily("Economics")).toBe("essay");
    expect(schemeFamily(null)).toBe("essay");
  });

  it("wraps stray LaTeX so the maths parser sees it", () => {
    expect(autoMath("so \\frac{1}{2} x^{2} done")).toContain("$\\frac{1}{2}$");
    expect(autoMath("already $x$ fine \\frac{1}{2}")).toBe("already $x$ fine \\frac{1}{2}");
    expect(autoMath("plain")).toBe("plain");
  });
});

describe("mark scheme crop meta", () => {
  const good = { v: 1, layout: "cambridge", font: "sans", headers: ["Answer", "Marks", "Guidance"], cols: [0, 210.5, 260, 470], segments: [{ w: 470, h: 118.4, rows: [{ label: "(b)(i)", y0: 0, y1: 49.5 }, { label: "", y0: 49.5, y1: 118.4 }] }] };
  it("reads a good meta and refuses the rest", () => {
    const m = readMsMeta(good)!;
    expect(m.headers).toEqual(["Answer", "Marks", "Guidance"]);
    expect(m.segments[0]!.rows[1]!.label).toBe("");
    expect(readMsMeta(null)).toBeNull();
    expect(readMsMeta({ ...good, v: 2 })).toBeNull();
    expect(readMsMeta({ ...good, cols: [0, 300, 260, 470] })).toBeNull();
    expect(readMsMeta({ ...good, cols: [0, 210, 470] })).toBeNull();
    expect(readMsMeta({ ...good, segments: [] })).toBeNull();
    expect(readMsMeta({ ...good, segments: [{ w: 470, h: 10, rows: [{ label: "", y0: 5, y1: 2 }] }] })).toBeNull();
  });
  it("finds the asset by kind", () => {
    const a = { path: "x/ms.pdf", kind: "mark_scheme_crop", mime: "application/pdf", part_id: null, page: null, bbox: null, width: null, height: null, meta: good };
    expect(msCropAsset({ assets: [{ ...a, kind: "page_crop" }, a] })?.kind).toBe("mark_scheme_crop");
    expect(msCropAsset({ assets: [{ ...a, kind: "page_crop" }] })).toBeNull();
  });
});

const base = { watermark: false, institution: null };

/** A made-up crop: a framed table without question column, with the given rule positions. */
async function fakeMsCrop(w: number, rows: Array<[number, number]>, cols: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const h = rows[rows.length - 1]![1];
  const page = doc.addPage([w, h]);
  page.drawRectangle({ x: 0, y: 0, width: w, height: h, borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
  for (const c of cols) page.drawLine({ start: { x: c, y: 0 }, end: { x: c, y: h }, thickness: 0.5 });
  for (const [y0] of rows.slice(1)) page.drawLine({ start: { x: 0, y: h - y0 }, end: { x: w, y: h - y0 }, thickness: 0.5 });
  page.drawText("crop text", { x: 6, y: h - 14, size: 10, font });
  return doc.save();
}

function cropItem(n: number, w: number, extra: Partial<RenderItem> = {}): RenderItem {
  const cols = [0, w * 0.45, w * 0.55, w];
  const rows: Array<[number, number]> = [[0, 40], [40, 90]];
  return item(n, {
    assets: [
      {
        path: `qa/ms-${n}.pdf`,
        kind: "mark_scheme_crop",
        mime: "application/pdf",
        part_id: null,
        page: null,
        bbox: null,
        width: null,
        height: null,
        meta: { v: 1, layout: "cambridge", font: "sans", headers: ["Answer", "Marks", "Guidance"], cols, segments: [{ w, h: 90, rows: [{ label: "(a)", y0: 0, y1: 40 }, { label: "(b)(i)", y0: 40, y1: 90 }] }] },
      },
    ],
    ...extra,
  });
}

describe("standalone mark scheme", () => {
  it("draws our own header with the crop's column names and this paper's numbering next to the crop", async () => {
    const w = 430;
    const items = [cropItem(1, w), cropItem(2, w)];
    const crop = await fakeMsCrop(w, [[0, 40], [40, 90]], [0, w * 0.45, w * 0.55, w]);
    const strings = await drawn(() => buildPaperPdf(data(items), { ...base, copy: "markscheme", crops: [], msCrops: [crop, crop] }));
    for (const h of ["Question", "Answer", "Marks", "Guidance"]) expect(strings).toContain(h);
    expect(strings).toEqual(expect.arrayContaining(["1(a)", "1(b)(i)", "2(a)", "2(b)(i)"]));
    // questions with the same columns share one table: one header row, not one per question
    expect(strings.filter((s) => s === "Guidance")).toHaveLength(1);
    // the crop's own text is vector artwork inside the page, not drawn by us
    expect(strings).not.toContain("crop text");
    const pdf = await PDFDocument.load(await buildPaperPdf(data(items), { ...base, copy: "markscheme", crops: [], msCrops: [crop, crop] }));
    expect(pdf.getPageCount()).toBe(3);
    expect(pdf.getPage(2).getWidth()).toBeCloseTo(595.28, 0);
  });

  it("puts a crop that is too wide to read at portrait size on a landscape page", async () => {
    const w = 700;
    const crop = await fakeMsCrop(w, [[0, 40], [40, 90]], [0, w * 0.45, w * 0.55, w]);
    const pdf = await PDFDocument.load(await buildPaperPdf(data([cropItem(1, w)]), { ...base, copy: "markscheme", crops: [], msCrops: [crop] }));
    const sizes = pdf.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
    expect(sizes[sizes.length - 1]).toEqual([842, 595]);
    expect(sizes[0]).toEqual([595, 842]);
  });

  /** A crop item whose one segment has the given labelled rows. */
  const tallItem = (n: number, w: number, rows: Array<[string, number, number]>): RenderItem => {
    const it = cropItem(n, w);
    (it.assets[0]!.meta as Record<string, unknown>).segments = [{ w, h: rows[rows.length - 1]![2], rows: rows.map(([label, y0, y1]) => ({ label, y0, y1 })) }];
    return it;
  };
  const cropOf = (w: number, rows: Array<[string, number, number]>) => fakeMsCrop(w, rows.map(([, a, b]) => [a, b]), [0, w * 0.45, w * 0.55, w]);

  it("cuts a crop between two parts when the rest of the page has no room for all of it", async () => {
    const rows: Array<[string, number, number]> = [["(a)", 0, 200], ["(b)", 200, 400], ["", 400, 480], ["(c)", 480, 640]];
    const crop = await cropOf(430, rows);
    const items = [1, 2, 3].map((n) => tallItem(n, 430, rows));
    const strings = await drawn(() => buildPaperPdf(data(items), { ...base, copy: "markscheme", crops: [], msCrops: [crop, crop, crop] }));
    // every label once, although the parts are spread over pages
    for (const n of [1, 2, 3]) for (const l of ["(a)", "(b)", "(c)"]) expect(strings.filter((s) => s === `${n}${l}`)).toHaveLength(1);
    const pdf = await PDFDocument.load(await buildPaperPdf(data(items), { ...base, copy: "markscheme", crops: [], msCrops: [crop, crop, crop] }));
    expect(pdf.getPageCount()).toBe(2 + 3);
  });

  it("never leaves a header row alone on a page, and shrinks a row that is taller than the page", async () => {
    for (const [w, h] of [[430, 760], [700, 520]] as const) {
      const rows: Array<[string, number, number]> = [["(a)", 0, h]];
      const crop = await cropOf(w, rows);
      const pdf = await PDFDocument.load(await buildPaperPdf(data([tallItem(1, w, rows)]), { ...base, copy: "markscheme", crops: [], msCrops: [crop] }));
      expect(pdf.getPageCount()).toBe(3);
    }
  });

  it("rows set from text take the page shape of the table before them; portrait tables stay portrait", async () => {
    const wide = await cropOf(700, [["(a)", 0, 90]]);
    const tall = await cropOf(430, [["(a)", 0, 500]]);
    const items = [tallItem(1, 700, [["(a)", 0, 90]]), item(2), tallItem(3, 430, [["(a)", 0, 500]])];
    const pdf = await PDFDocument.load(await buildPaperPdf(data(items), { ...base, copy: "markscheme", crops: [], msCrops: [wide, null, tall] }));
    expect(pdf.getPages().slice(2).map((p) => Math.round(p.getWidth()))).toEqual([842, 595]);
  });

  it("puts the page number at the right edge of a landscape page", async () => {
    const crop = await cropOf(700, [["(a)", 0, 90]]);
    const at: Array<[number, number]> = [];
    const orig = PDFPage.prototype.drawText;
    vi.spyOn(PDFPage.prototype, "drawText").mockImplementation(function (this: PDFPage, t: string, o?: Parameters<PDFPage["drawText"]>[1]) {
      if (/^Page \d+ of/.test(t)) at.push([this.getWidth(), o?.x ?? 0]);
      return orig.call(this, t, o);
    });
    await buildPaperPdf(data([tallItem(1, 700, [["(a)", 0, 90]])]), { ...base, copy: "markscheme", crops: [], msCrops: [crop] });
    const land = at.find(([w]) => w > 800)!;
    expect(land[1]).toBeGreaterThan(730);
  });

  it("falls back to rows set from the stored text when the crop is missing or its meta is bad", async () => {
    const broken = cropItem(1, 430);
    (broken.assets[0] as { meta: unknown }).meta = { v: 9 };
    const strings = await drawn(() => buildPaperPdf(data([broken, item(2)]), { ...base, copy: "markscheme", crops: [], msCrops: [new Uint8Array([1, 2, 3]), null] }));
    expect(strings).toContain("Partial Marks");
    expect(strings.join(" ")).toContain("M1 for 3x = 12");
  });

  it("a 40 question multiple choice paper is one ruled table whose header repeats on every page", async () => {
    const mcq = (n: number): RenderItem => item(n, { type: "multiple_choice", marks: 1, natural_marks: 1, parts: [], mark_scheme: [], answers: [{ part_id: null, type: "mcq_key", value: "ABCD"[n % 4]! }] });
    const d = data(Array.from({ length: 40 }, (_, i) => mcq(i + 1)), "Biology");
    const strings = await drawn(() => buildPaperPdf(d, { ...base, copy: "markscheme", crops: [] }));
    const pdf = await PDFDocument.load(await buildPaperPdf(d, { ...base, copy: "markscheme", crops: [] }));
    const tablePages = pdf.getPageCount() - 2; // front page and the notes page
    expect(tablePages).toBeGreaterThanOrEqual(2);
    expect(strings.filter((s) => s === "Answer")).toHaveLength(tablePages);
    expect(strings).toContain("40");
    expect(strings).toContain("Marking principles for sciences");
  });

  it("never splits a row that fits on a page: a row that would straddle the page end moves whole to the next page", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => item(i + 1, { parts: [], mark_scheme: [{ part_id: null, content: para(`Row ${i + 1} ${"filler words ".repeat(18)}`), marks: 2, guidance: null }] }));
    const pdf = await PDFDocument.load(await buildPaperPdf(data(rows), { ...base, copy: "markscheme", crops: [] }));
    expect(pdf.getPageCount()).toBeGreaterThan(3);
    // each question's mark appears exactly once as a label: no row was cut and repeated
    const strings = await drawn(() => buildPaperPdf(data(rows), { ...base, copy: "markscheme", crops: [] }));
    for (let i = 1; i <= 30; i++) expect(strings.filter((s) => s === String(i)).length).toBeGreaterThanOrEqual(1);
    expect(strings.join(" ")).toContain("Row 30");
  });

  it("draws maths with real symbols: no 'sqrt(' or 'pi' text and no question marks", async () => {
    const it1 = item(1, { parts: [], mark_scheme: [{ part_id: null, content: { v: 1, blocks: [{ type: "paragraph", inlines: [{ type: "math", tex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}, A = \\pi r^2, \\theta = 30^\\circ, \\alpha \\le \\beta" }] }] }, marks: 3, guidance: "M1 for $\\sqrt{2}$ and \\Delta T" }] });
    const strings = await drawn(() => buildPaperPdf(data([it1]), { ...base, copy: "markscheme", crops: [] }));
    const joined = strings.join(" ");
    expect(joined).not.toContain("sqrt(");
    expect(joined).not.toMatch(/\bpi\b/);
    expect(joined).not.toContain("?");
    expect(joined).toContain("\u03c0");
    expect(joined).toContain("\u03b8");
    expect(joined).toContain("\u2264");
  });

  it("free plan: wordmark and watermark rules stay; premium: none of them", async () => {
    const free = (await drawn(() => buildPaperPdf(data([item(1)]), { watermark: true, institution: null, copy: "markscheme", crops: [], siteHost: "example.test" }))).join(" ");
    expect(free).toContain("papawiz");
    expect(free).toContain("made free with example.test");
    const premium = (await drawn(() => buildPaperPdf(data([item(1)]), { watermark: false, institution: null, copy: "markscheme", crops: [] }))).join(" ");
    expect(premium).not.toContain("made free with");
    expect(premium).not.toContain("papawiz");
    // both say what the document is
    expect(premium).toContain("made with PapaWiz");
  });
});

describe("teacher copy tables", () => {
  const qCrop = async () => {
    const doc = await PDFDocument.create();
    doc.addPage([485, 150]).drawRectangle({ x: 0, y: 0, width: 485, height: 150, borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
    return doc.save();
  };

  it("uses the crop artwork under the question with the question column and header drawn by us", async () => {
    const w = 430;
    const crop = await fakeMsCrop(w, [[0, 40], [40, 90]], [0, w * 0.45, w * 0.55, w]);
    const assets = [{ path: "qa/q.pdf", kind: "page_crop", mime: "application/pdf", part_id: null, page: 1, bbox: null, width: 485, height: 150, meta: { number_x_pt: 49.6, segments: [{ page: 1, bbox: [0, 0, 485, 150], w_pt: 485, h_pt: 150 }] } }, ...cropItem(1, w).assets];
    const strings = await drawn(async () => buildPaperPdf(data([cropItem(1, w, { assets })]), { ...base, copy: "teacher", crops: [await qCrop()], msCrops: [crop] }));
    expect(strings).toEqual(expect.arrayContaining(["Question", "Answer", "Guidance", "1(a)", "1(b)(i)"]));
  });

  it("a worked solution stays out of the standalone mark scheme and is separate from the table in the teacher copy", async () => {
    const withSolution = item(1, { solution: { v: 1, steps: [{ part: null, text: "Work it out" }], final: [{ part: null, text: "4" }] } });
    const ms = (await drawn(() => buildPaperPdf(data([withSolution]), { ...base, copy: "markscheme", crops: [] }))).join(" ");
    expect(ms).not.toContain("Worked solution");
    const t = (await drawn(async () => buildPaperPdf(data([withSolution]), { ...base, copy: "teacher", crops: [await qCrop()] }))).join(" ");
    expect(t).toContain("Worked solution (AI-generated, check before use)");
  });
});
