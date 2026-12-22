import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildPaperPdf } from "../render";
import { isRemarked, paperKind, parsePdfCopy, totalMarks, type RenderData, type RenderItem } from "../types";

async function fixtureCrop(sizes: Array<[number, number]>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  for (const [w, h] of sizes) {
    const page = doc.addPage([w, h]);
    page.drawText("(a) Work out the value of x.", { x: 2, y: h - 12, size: 11, font });
    page.drawRectangle({ x: 0, y: 0, width: w, height: h, borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
    page.drawText("[3]", { x: w - 20, y: 6, size: 11, font });
  }
  return doc.save();
}

const msContent = (...t: string[]) => ({ v: 1, blocks: t.map((x) => ({ type: "paragraph", inlines: [{ type: "text", text: x }] })) });

function item(n: number, extra: Partial<RenderItem> = {}): RenderItem {
  return {
    position: n,
    question_id: `00000000-0000-0000-0000-00000000000${n}`,
    part_ids: null,
    marks: 3,
    natural_marks: 3,
    marks_override: null,
    locked: false,
    question_number: String(n + 4),
    source: { year: 2023, series: "May/Jun", paper: "4", variant: "2", component: "42" },
    type: "structured",
    difficulty: "medium",
    assets: [
      {
        path: `qa/fixture-${n}.pdf`,
        kind: "page_crop",
        mime: "application/pdf",
        part_id: null,
        page: 5,
        bbox: null,
        width: 485,
        height: 500,
        meta: { number_x_pt: 49.6, segments: [{ page: 5, bbox: [72, 60, 557, 360], w_pt: 485, h_pt: 300 }] },
      },
    ],
    parts: [
      { id: `a${n}`, label: `${n + 4}(a)`, marks: 1, parent_id: null },
      { id: `b${n}`, label: `${n + 4}(b)`, marks: 2, parent_id: null },
    ],
    mark_scheme: [
      { part_id: `b${n}`, content: msContent("M1 for substituting", "A1 for x = 7"), marks: 2, guidance: "allow 7.0" },
      { part_id: `a${n}`, content: msContent("B1 for 12"), marks: 1, guidance: null },
    ],
    answers: [],
    ...extra,
  };
}

function data(items: RenderItem[], extra: Partial<RenderData["paper"]> = {}): RenderData {
  return {
    paper: {
      id: "11111111-1111-1111-1111-111111111111",
      title: "0580 algebra practice",
      status: "draft",
      kind: "exam",
      total_marks: 999, // stale on purpose: totals must come from the items
      target_marks: 40,
      duration_minutes: 45,
      instructions: null,
      created_at: "2026-12-20T10:00:00Z",
      user_id: "22222222-2222-2222-2222-222222222222",
      request: {},
      ...extra,
    },
    syllabus: { code: "0580", title: "Mathematics", subject: "Mathematics", qualification: "Cambridge IGCSE", board: "Cambridge International", board_short: "Cambridge", version: "2025-2027" },
    items,
  };
}

/** Every string drawn by pdf-lib while `fn` runs. */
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

afterEach(() => vi.restoreAllMocks());

const base = { watermark: false, institution: null };

describe("copies", () => {
  it("teacher copy puts the ruled mark scheme under every question, parts in order, with marks", async () => {
    const items = [item(1), item(2)];
    const crops = [await fixtureCrop([[485, 200]]), await fixtureCrop([[485, 200]])];
    const strings = await drawn(() => buildPaperPdf(data(items), { ...base, copy: "teacher", crops }));
    const joined = strings.join(" ");
    // two tables, each with the header row and this paper's numbering
    expect(strings.filter((t) => t === "Partial Marks")).toHaveLength(2);
    expect(strings.filter((t) => t === "Question").length).toBeGreaterThanOrEqual(2);
    expect(strings.indexOf("1(a)")).toBeLessThan(strings.indexOf("1(b)"));
    expect(strings.indexOf("1(b)")).toBeLessThan(strings.indexOf("2(a)"));
    expect(joined).toContain("A1 for x = 7");
    expect(joined).toContain("allow 7.0");
    expect(strings).toContain("2");
    // the sources list sits at the end, with the grid page title
    expect(joined).toContain("Sources");
    expect(strings.indexOf("Sources")).toBeGreaterThan(strings.lastIndexOf("A1"));
    // student copy has none of it
    const student = (await drawn(() => buildPaperPdf(data(items), { ...base, copy: "student", crops }))).join("\n");
    expect(student).not.toContain("Partial Marks");
    expect(student).not.toContain("Sources");
  });

  it("the legacy teacher flag still means the teacher copy", async () => {
    const crops = [await fixtureCrop([[485, 200]])];
    const s = (await drawn(() => buildPaperPdf(data([item(1)]), { ...base, teacher: true, crops }))).join("\n");
    expect(s).toContain("Partial Marks");
  });

  it("teacher copy of a long mark scheme wraps and spills onto more pages without losing lines", async () => {
    const long = Array.from({ length: 70 }, (_, i) => `Marking point ${i} ${"word ".repeat(30)}`);
    const heavy = item(1, { mark_scheme: [{ part_id: null, content: msContent(...long), marks: 3, guidance: null }], parts: [] });
    const crops = [await fixtureCrop([[485, 300]])];
    const d = data([heavy]);
    const strings = await drawn(() => buildPaperPdf(d, { ...base, copy: "teacher", crops }));
    expect(strings.join(" ")).toContain("Marking point 69");
    // a row taller than a page is cut in pieces and the table's header row repeats on the next page
    expect(strings.filter((t) => t === "Partial Marks").length).toBeGreaterThan(1);
    const pdf = await PDFDocument.load(await buildPaperPdf(d, { ...base, copy: "teacher", crops }));
    expect(pdf.getPageCount()).toBeGreaterThan(3);
  });

  it("re-marked questions get the note (teacher) and a badge (student and teacher) with effective marks", async () => {
    const re = item(1, { marks: 5, natural_marks: 3, marks_override: 5 });
    const crops = [await fixtureCrop([[485, 200]]), await fixtureCrop([[485, 200]])];
    const d = data([re, item(2)]);
    expect(isRemarked(re)).toBe(true);
    for (const copy of ["student", "teacher"] as const) {
      const s = await drawn(() => buildPaperPdf(d, { ...base, copy, crops }));
      expect(s).toContain("re-marked [5 marks]");
      expect(s.filter((x) => x.startsWith("re-marked")).length).toBe(1);
    }
    const t = (await drawn(() => buildPaperPdf(d, { ...base, copy: "teacher", crops }))).join("\n");
    expect(t.replace(/\n/g, " ")).toContain("Re-marked for this paper: the board gave 3 marks, this paper awards 5.");
    const st = (await drawn(() => buildPaperPdf(d, { ...base, copy: "student", crops }))).join("\n");
    expect(st).not.toContain("Re-marked");
  });

  it("totals use the effective marks, not the stale stored total", async () => {
    const d = data([item(1, { marks: 5, natural_marks: 3, marks_override: 5 }), item(2)]);
    expect(totalMarks(d)).toBe(8);
    const crops = [await fixtureCrop([[485, 200]]), await fixtureCrop([[485, 200]])];
    const s = await drawn(() => buildPaperPdf(d, { ...base, copy: "student", crops }));
    expect(s.join("\n")).toContain("The total mark for this paper is 8.");
    expect(s.join("\n")).not.toContain("999");
    const ws = await drawn(() => buildPaperPdf({ ...d, paper: { ...d.paper, kind: "worksheet" } }, { ...base, copy: "student", crops }));
    expect(ws).toContain("/ 8");
    const ms = await drawn(() => buildPaperPdf(d, { ...base, copy: "markscheme", crops: [] }));
    expect(ms.join(" ")).toContain("Maximum Mark: 8");
  });
});

describe("markscheme copy", () => {
  it("is a standalone document: front page, marking notes, then the ruled table numbered by position", async () => {
    const items = [item(3, { marks: 4, natural_marks: 3, marks_override: 4 }), item(7)];
    const d = data(items);
    const strings = await drawn(() => buildPaperPdf(d, { ...base, copy: "markscheme", crops: [] }));
    const j = strings.join(" ");
    expect(j).toContain("MARK SCHEME");
    expect(j).toContain("MATHEMATICS");
    expect(j).toContain("Maximum Mark: 7");
    expect(j).toContain("Practice paper, not an official exam document");
    expect(j).toContain("Marking principles for mathematics");
    expect(j).toContain("Shorthand");
    // the ruled table: header row, this paper's numbers, the re-mark line after the board's rows
    for (const h of ["Question", "Answer", "Marks", "Partial Marks"]) expect(strings).toContain(h);
    expect(strings).toEqual(expect.arrayContaining(["1(a)", "1(b)", "2(a)", "2(b)"]));
    expect(strings).not.toContain("3(a)");
    expect(strings).not.toContain("7(a)");
    expect(j).toContain("Re-marked for this paper: the board gave 3 marks, this paper awards 4.");
    expect(j).not.toMatch(/Sources|Teacher copy|Answer \/ mark scheme/);
    const pdf = await PDFDocument.load(await buildPaperPdf(d, { ...base, copy: "markscheme", crops: [] }));
    expect(pdf.getPageCount()).toBe(3);
    expect(pdf.getTitle()).toBe("0580 algebra practice - mark scheme");
  });

  it("applies the free-user watermark and not the premium one", async () => {
    const d = data([item(1)]);
    const free = (await drawn(() => buildPaperPdf(d, { watermark: true, institution: null, copy: "markscheme", crops: [], siteHost: "example.test" }))).join("\n");
    expect(free).toContain("made free with example.test");
    expect(free).toContain("papawiz");
    const premium = (await drawn(() => buildPaperPdf(d, { watermark: false, institution: "Dhaka Grammar", copy: "markscheme", crops: [] }))).join("\n");
    expect(premium).not.toContain("made free with");
    expect(premium).not.toContain("papawiz");
  });

  it("flows many questions onto several pages", async () => {
    const items = Array.from({ length: 25 }, (_, i) => item((i % 8) + 1));
    const pdf = await PDFDocument.load(await buildPaperPdf(data(items), { ...base, copy: "markscheme", crops: [] }));
    expect(pdf.getPageCount()).toBeGreaterThan(1);
  });
});

describe("worksheet kind", () => {
  const ws = (items: RenderItem[], extra: Partial<RenderData["paper"]> = {}) => data(items, { kind: "worksheet", duration_minutes: 90, ...extra });

  it("has a compact header instead of the cover, candidate box and time banner", async () => {
    const items = [item(1), item(2), item(3)];
    const crops = await Promise.all(items.map(() => fixtureCrop([[485, 150]])));
    expect(paperKind(ws(items))).toBe("worksheet");
    const strings = await drawn(() => buildPaperPdf(ws(items), { ...base, copy: "student", crops }));
    const j = strings.join("\n");
    expect(j).toContain("Name");
    expect(j).toContain("Date");
    expect(j).toContain("Score");
    expect(j).toContain("/ 9");
    expect(j).not.toMatch(/TOTAL MARKS|TIME|CANDIDATE NAME|1 hour|90 minutes|Instructions|Information/i);
    // three short crops and no cover: all on a single page
    const pdf = await PDFDocument.load(await buildPaperPdf(ws(items), { ...base, copy: "student", crops }));
    expect(pdf.getPageCount()).toBe(1);
  });

  it("shows custom instructions as a Notes line, never the default exam instructions", async () => {
    const crops = [await fixtureCrop([[485, 150]])];
    const withNotes = (await drawn(() => buildPaperPdf(ws([item(1)], { instructions: ["Show all working.", "Calculators allowed."] }), { ...base, copy: "student", crops }))).join("\n");
    expect(withNotes).toContain("Notes: Show all working. Calculators allowed.");
    const without = (await drawn(() => buildPaperPdf(ws([item(1)]), { ...base, copy: "student", crops }))).join("\n");
    expect(without).not.toContain("Notes:");
    expect(without).not.toContain("Answer all questions");
  });

  it("flows questions continuously (no new page per question) and keeps a question together", async () => {
    const items = Array.from({ length: 5 }, (_, i) => item(i + 1));
    const small = await fixtureCrop([[485, 180]]);
    const flowing = await PDFDocument.load(await buildPaperPdf(ws(items), { ...base, copy: "student", crops: items.map(() => small) }));
    expect(flowing.getPageCount()).toBe(2); // 5 x 180pt + header: 4 on page 1
    // a two-segment question that fits on one page is not split across pages
    const two = await fixtureCrop([[485, 220], [485, 220]]);
    const crops = [await fixtureCrop([[485, 300]]), await fixtureCrop([[485, 300]]), two];
    const pdf = await PDFDocument.load(await buildPaperPdf(ws([item(1), item(2), item(3)]), { ...base, copy: "student", crops }));
    expect(pdf.getPageCount()).toBe(2);
  });

  it("teacher copy of a worksheet is solved too and still has no cover", async () => {
    const crops = [await fixtureCrop([[485, 150]])];
    const j = (await drawn(() => buildPaperPdf(ws([item(1)]), { ...base, copy: "teacher", crops }))).join("\n");
    expect(j).toContain("Partial Marks");
    expect(j).toContain("Score");
    expect(j).not.toMatch(/TIME|CANDIDATE/);
  });
});

describe("parsePdfCopy", () => {
  it("defaults to student, keeps teacher, accepts markscheme and rejects the rest", () => {
    expect(parsePdfCopy(null)).toBe("student");
    expect(parsePdfCopy(undefined)).toBe("student");
    expect(parsePdfCopy("")).toBe("student");
    expect(parsePdfCopy("student")).toBe("student");
    expect(parsePdfCopy("teacher")).toBe("teacher");
    expect(parsePdfCopy("markscheme")).toBe("markscheme");
    expect(parsePdfCopy("answers")).toBeNull();
  });
});

describe("exam cover", () => {
  it("keeps the cover with the time and total banner, marked as the teacher copy when teacher", async () => {
    const crops = [await fixtureCrop([[485, 150]])];
    const st = (await drawn(() => buildPaperPdf(data([item(1)]), { ...base, copy: "student", crops }))).join("\n");
    expect(st).toContain("INSTRUCTIONS");
    expect(st).toContain("CANDIDATE");
    expect(st).toContain("You must answer on the question paper.");
    expect(st).not.toContain("TEACHER COPY");
    const te = (await drawn(() => buildPaperPdf(data([item(1)]), { ...base, copy: "teacher", crops }))).join("\n");
    expect(te).toContain("TEACHER COPY");
  });
});

const solution = {
  v: 1,
  steps: [
    { part: "(a)", text: "Substitute x = 3: 2 \u00d7 3\u00b2 \u2212 5 = 13." },
    { part: "(b)", text: "Solve 2x\u00b2 = 18, so x = \u00b13. Then \u221a18 \u2248 4.24 and \u03c0r\u00b2 \u2264 50 at 25\u00b0." },
    { part: "(b)", text: "Check: 18 \u00f7 2 \u2260 8, so reject." },
  ],
  final: [
    { part: "(a)", text: "13" },
    { part: "(b)", text: "x = 3 or x = \u22123" },
  ],
  notes: "Accept 3.0 for full marks.",
};

describe("worked solutions (teacher copy only)", () => {
  const SOL_HEAD = "Worked solution (AI-generated, check before use)";

  it("draws the solution after the mark scheme block, with part labels, final answers and notes", async () => {
    const items = [item(1, { solution })];
    const crops = [await fixtureCrop([[485, 200]])];
    const strings = await drawn(() => buildPaperPdf(data(items), { ...base, copy: "teacher", crops }));
    const joined = strings.join("\n");
    expect(strings).toContain(SOL_HEAD);
    // after the last mark scheme line, before the sources
    expect(strings.indexOf(SOL_HEAD)).toBeGreaterThan(strings.lastIndexOf("A1"));
    expect(strings.indexOf(SOL_HEAD)).toBeLessThan(strings.indexOf("Sources"));
    // unicode maths is substituted safely, never crashes or prints "?"
    expect(joined).toContain("2 \u00d7 3\u00b2 - 5 = 13");
    expect(joined).toContain("sqrt(18) ~ 4.24");
    expect(joined).toContain("pi*r\u00b2 <= 50 at 25\u00b0");
    expect(joined).toContain("18 \u00f7 2 =/= 8");
    expect(strings).toContain("Final answers");
    expect(joined).toContain("(b) x = 3 or x = -3");
    expect(joined).toContain("Notes: Accept 3.0 for full marks.");
    // part label is its own line, steps keep their order
    expect(strings.indexOf("(a)")).toBeLessThan(strings.indexOf("(b)"));
    expect(strings.some((t) => t.includes("?"))).toBe(false);
  });

  it("is on the teacher copy of a worksheet too", async () => {
    const crops = [await fixtureCrop([[485, 200]])];
    const strings = await drawn(() => buildPaperPdf(data([item(1, { solution })], { kind: "worksheet" }), { ...base, copy: "teacher", crops }));
    expect(strings).toContain(SOL_HEAD);
  });

  it("draws nothing when the solution is missing, null or unusable", async () => {
    const crops = [await fixtureCrop([[485, 200]])];
    for (const sol of [undefined, null, { v: 1, steps: [], final: [] }, { steps: "nope" }, "garbage"] as unknown[]) {
      const strings = await drawn(() => buildPaperPdf(data([item(1, { solution: sol as RenderItem["solution"] })]), { ...base, copy: "teacher", crops }));
      expect(strings.join("\n")).not.toContain("Worked solution");
      expect(strings.join("\n")).toContain("Partial Marks");
    }
  });

  it("never appears on the student copy or the standalone mark scheme", async () => {
    const items = [item(1, { solution })];
    const crops = [await fixtureCrop([[485, 200]])];
    for (const copy of ["student", "markscheme"] as const) {
      const strings = await drawn(() => buildPaperPdf(data(items), { ...base, copy, crops: copy === "markscheme" ? [] : crops }));
      expect(strings.join("\n")).not.toContain("Worked solution");
      expect(strings.join("\n")).not.toContain("Accept 3.0");
    }
  });

  it("student and mark scheme output is identical with or without a solution on the item", async () => {
    const crops = [await fixtureCrop([[485, 200]])];
    for (const copy of ["student", "markscheme"] as const) {
      const a = await drawn(() => buildPaperPdf(data([item(1, { solution })]), { ...base, copy, crops: copy === "markscheme" ? [] : crops }));
      const b = await drawn(() => buildPaperPdf(data([item(1)]), { ...base, copy, crops: copy === "markscheme" ? [] : crops }));
      expect(a.filter((t) => !/Page \d+ of/.test(t))).toEqual(b.filter((t) => !/Page \d+ of/.test(t)));
    }
  });

  it("a very long solution is shortened, the next question's block still follows, and it spills over pages", async () => {
    const steps = Array.from({ length: 60 }, (_, i) => ({ part: null, text: `Step ${i + 1}: ${"rearrange and simplify ".repeat(8)}` }));
    const items = [item(1, { solution: { v: 1, steps, final: [{ part: null, text: "42" }] } }), item(2)];
    const crops = [await fixtureCrop([[485, 200]]), await fixtureCrop([[485, 200]])];
    const strings = await drawn(() => buildPaperPdf(data(items), { ...base, copy: "teacher", crops }));
    expect(strings).toContain("(solution shortened: too long to print)");
    expect(strings).toContain("Worked solution, question 1 (continued)");
    expect(strings).toContain("2(a)"); // question 2's table still follows
  });
});

// Writes real sample PDFs for eyeballing: PDF_SAMPLE_DIR=/tmp/pdf2-samples npx vitest run copies
describe.skipIf(!process.env.PDF_SAMPLE_DIR)("sample output", () => {
  it("writes student, teacher, markscheme and worksheet PDFs", async () => {
    const dir = process.env.PDF_SAMPLE_DIR!;
    mkdirSync(dir, { recursive: true });
    const long = Array.from({ length: 40 }, (_, i) => `M1 for method step ${i + 1}: ${"substitute and rearrange ".repeat(6)}`);
    const items = [
      item(1),
      item(2, { marks: 5, natural_marks: 3, marks_override: 5 }),
      item(3, { mark_scheme: [{ part_id: null, content: msContent(...long), marks: 3, guidance: "Do not accept 7.5" }], parts: [] }),
      item(4, { type: "multiple_choice", marks: 1, natural_marks: 1, mark_scheme: [], parts: [], answers: [{ part_id: null, type: "mcq_key", value: "C" }] }),
      item(5, { solution }),
    ];
    items[0] = { ...items[0]!, solution };
    const crops = await Promise.all(items.map((_, i) => fixtureCrop([[485, 180 + i * 40]])));
    const exam = data(items);
    const worksheet = data(items, { kind: "worksheet", title: "Quadratics warm-up", instructions: ["Show all working.", "Calculator allowed for part (b)."] });
    for (const [name, d, copy] of [
      ["student", exam, "student"],
      ["teacher", exam, "teacher"],
      ["markscheme", exam, "markscheme"],
      ["worksheet", worksheet, "student"],
      ["worksheet-teacher", worksheet, "teacher"],
    ] as const) {
      writeFileSync(`${dir}/${name}.pdf`, await buildPaperPdf(d, { watermark: name !== "teacher", institution: null, copy, crops: copy === "markscheme" ? [] : crops }));
    }
  });
});
