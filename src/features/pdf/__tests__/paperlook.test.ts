import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { buildPaperPdf } from "../render";
import { FEATURE, resolveBranding } from "@/features/branding/resolve";
import { coverText, isMcqPaper, layoutFor, subjectKind, usesSerif } from "../cover";
import { needsBlankPage, showsTurnOver } from "../frame";
import { buildAiQuestionLines, AI_INDENT } from "../ai-item";
import { layoutQuestions, CONTENT, SPACING } from "../layout";
import type { RenderData, RenderItem } from "../types";

const CROPS = process.env.PAPER_CROPS_DIR;
const OUT = process.env.PDF_SAMPLE_DIR;

async function fakeCrop(h: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const page = doc.addPage([485, h]);
  page.drawText("(a) Work out the value of x.", { x: 2, y: h - 12, size: 11, font });
  page.drawText("[2]", { x: 465, y: 6, size: 11, font });
  return doc.save();
}

function mk(n: number, extra: Partial<RenderItem> = {}, h = 120): RenderItem {
  return {
    position: n, question_id: `q${n}`, part_ids: null, marks: 2, locked: false, question_number: String(n),
    source: null, type: "structured", difficulty: "medium",
    assets: [{ path: `qa/${n}.pdf`, kind: "page_crop", mime: "application/pdf", part_id: null, page: 1, bbox: null, width: 485, height: h, meta: { number_x_pt: 49.6, segments: [{ page: 1, bbox: [63.1, 60, 548, 60 + h], w_pt: 485, h_pt: h }] } }],
    parts: [], mark_scheme: [], answers: [], ...extra,
  };
}

function paper(items: RenderItem[], o: { subject?: string; board?: string; kind?: "exam" | "worksheet"; title?: string; qual?: string } = {}): RenderData {
  return {
    paper: { id: "p", title: o.title ?? "Practice paper", status: "draft", kind: o.kind ?? "exam", total_marks: items.reduce((a, i) => a + i.marks, 0), target_marks: null, duration_minutes: 90, instructions: null, created_at: "2026-12-22T10:00:00Z", user_id: "u", request: {} },
    syllabus: { code: "0580", title: o.subject ?? "Mathematics", subject: o.subject ?? "Mathematics", qualification: o.qual ?? "Cambridge IGCSE", board: o.board ?? "Cambridge International", board_short: o.board ?? "Cambridge", version: null },
    items,
  };
}

describe("cover wording", () => {
  it("chooses the layout by board and the font by subject", () => {
    expect(layoutFor(paper([], { board: "Pearson Edexcel" }))).toBe("edexcel");
    expect(layoutFor(paper([], { board: "Cambridge" }))).toBe("cambridge");
    expect(layoutFor({ syllabus: null })).toBe("cambridge");
    expect(subjectKind("Mathematics A")).toBe("maths");
    expect(subjectKind("Physics")).toBe("science");
    expect(subjectKind("Economics")).toBe("commerce");
    expect(usesSerif("Mathematics")).toBe(true);
    expect(usesSerif("Physics")).toBe(false);
  });
  it("maths: instruments and calculator; science: calculator; economics: optional", () => {
    const m = coverText(paper([mk(1)]), { layout: "cambridge" });
    expect(m.need).toMatch(/Geometrical instruments/);
    expect(m.need).toMatch(/calculator/);
    expect(m.instructions.join(" ")).toMatch(/3 significant figures/);
    expect(coverText(paper([mk(1)], { subject: "Physics" }), { layout: "cambridge" }).need).toBe("a calculator");
    expect(coverText(paper([mk(1)], { subject: "Economics" }), { layout: "cambridge" }).need).toMatch(/optional/);
    expect(coverText(paper([mk(1)], { subject: "History" }), { layout: "cambridge" }).need).toBeNull();
  });
  it("multiple choice papers are answered on the paper and need no instruments", () => {
    const d = paper(Array.from({ length: 40 }, (_, i) => mk(i + 1, { type: "multiple_choice", marks: 1 })), { subject: "Physics" });
    expect(isMcqPaper(d)).toBe(true);
    const t = coverText(d, { layout: "cambridge" });
    expect(t.need).toMatch(/pencil/);
    expect(t.instructions.join(" ")).toMatch(/Answer all 40 questions/);
    expect(t.instructions.join(" ")).toMatch(/on this question paper/);
    expect(t.information.join(" ")).toMatch(/total mark for this paper is 40/);
  });
  it("keeps a teacher's own instructions and the template's extra line, and notes AI questions", () => {
    const d = paper([mk(1, { ai: { content: { stem: "x" } } })]);
    d.paper.instructions = ["Answer all questions.", "Bring a ruler."];
    const t = coverText(d, { layout: "edexcel", extra: "Room 4." });
    expect(t.instructions).toContain("Bring a ruler.");
    expect(t.instructions).toContain("Room 4.");
    expect(t.information.join(" ")).toMatch(/AI-made/);
    expect(t.advice.length).toBe(2);
  });
});

describe("page furniture rules", () => {
  it("blank page only when the total is odd, for exam student copies", () => {
    expect(needsBlankPage(5, { exam: true, student: true })).toBe(true);
    expect(needsBlankPage(6, { exam: true, student: true })).toBe(false);
    expect(needsBlankPage(5, { exam: false, student: true })).toBe(false);
    expect(needsBlankPage(5, { exam: true, student: false })).toBe(false);
  });
  it("Turn over on odd pages except the last", () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => showsTurnOver(n, 6, true))).toEqual([true, false, true, false, true, false]);
    expect(showsTurnOver(1, 6, false)).toBe(false);
  });
});

describe("layout: spread, gaps and closing line", () => {
  const box = (h: number) => ({ segments: [{ width: 485, height: h, x: 63 }] });
  it("spreads spare room over the gaps of a full page, never the last page", () => {
    const r = layoutQuestions([box(300), box(300), box(300)], { spread: 30, gap: 20 });
    const p0 = r.placements.filter((p) => p.page === 0);
    expect(p0).toHaveLength(2);
    const plain = layoutQuestions([box(300), box(300), box(300)], { gap: 20 });
    expect(p0[1]!.y).toBeLessThan(plain.placements[1]!.y);
    expect(p0[1]!.y).toBeGreaterThanOrEqual(CONTENT.bottom);
    expect(r.placements[2]!.y).toBe(plain.placements[2]!.y); // last page untouched
  });
  it("places the closing line under the last question, never on a page of its own", () => {
    const a = layoutQuestions([box(100)], { endRow: 34 });
    expect(a.end?.page).toBe(0);
    expect(a.end!.y).toBeLessThan(a.placements[0]!.y);
    const b = layoutQuestions([box(CONTENT.height - 10)], { endRow: 34 });
    expect(b.end).toBeUndefined();
    expect(b.pages).toBe(1);
    // little room: closer to the question, still on its page
    const c = layoutQuestions([box(CONTENT.height - 38)], { endRow: 34 });
    expect(c.end!.y).toBeGreaterThanOrEqual(CONTENT.bottom);
  });
  it("tight gap packs more multiple choice questions on a page", () => {
    const qs = Array.from({ length: 40 }, () => box(60));
    const tight = layoutQuestions(qs, { gap: SPACING.questionTight });
    const loose = layoutQuestions(qs, {});
    expect(tight.pages).toBeLessThanOrEqual(loose.pages);
    expect(tight.placements.filter((p) => p.page === 0).length).toBeGreaterThanOrEqual(8);
  });
});

describe("AI question typography", () => {
  const ai: RenderItem = {
    ...mk(1, { marks: 5, assets: [], question_id: null }),
    ai: { content: { v: 1, stem: "A car travels 150 km.", parts: [{ label: "a", text: "Find the speed.", marks: 2 }, { label: "b", text: "Find the time.", marks: 3 }] } },
  };
  const measure = (_f: string, size: number, t: string) => t.length * size * 0.5;
  it("tag is flush right, part labels are flagged bold, marks sit on the part line, text starts at the real text edge", () => {
    const lines = buildAiQuestionLines(ai, { number: 2, width: 520 }, measure);
    expect(lines[0]).toMatchObject({ tag: true, right: true });
    const parts = lines.filter((l) => /^\([ab]\)/.test(l.text));
    expect(parts).toHaveLength(2);
    expect(parts.every((l) => l.lab === true && l.indent === AI_INDENT)).toBe(true);
    expect(parts.map((l) => l.marks)).toEqual([2, 3]);
    expect(lines.filter((l) => l.rule)).toHaveLength(5);
  });
  it("renders as Times for maths and Helvetica for physics without crashing", async () => {
    for (const subject of ["Mathematics", "Physics"]) {
      const bytes = await buildPaperPdf(paper([ai], { subject }), { watermark: false, institution: null, crops: [null] });
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("buildPaperPdf look", () => {
  it("exam: cover + questions + end line, even page count (blank page when needed)", async () => {
    const crop = await fakeCrop(300);
    const items = [1, 2, 3, 4].map((n) => mk(n, {}, 300));
    for (const board of ["Cambridge International", "Pearson Edexcel"]) {
      const bytes = await buildPaperPdf(paper(items, { board }), { watermark: false, institution: null, crops: items.map(() => crop) });
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount() % 2).toBe(0);
    }
  });
  it("worksheets never get a blank page and teacher copies are untouched", async () => {
    const crop = await fakeCrop(300);
    const items = [1, 2, 3].map((n) => mk(n, {}, 300));
    const ws = await PDFDocument.load(await buildPaperPdf(paper(items, { kind: "worksheet" }), { watermark: true, institution: null, crops: items.map(() => crop) }));
    expect(ws.getPageCount()).toBe(2);
    const t = await PDFDocument.load(await buildPaperPdf(paper(items), { watermark: false, institution: null, copy: "teacher", crops: items.map(() => crop) }));
    expect(t.getPageCount()).toBeGreaterThan(1);
  });
});

describe.skipIf(!CROPS || !OUT)("sample papers", () => {
  it("writes the look samples", async () => {
    const meta = JSON.parse(readFileSync(`${CROPS}/meta.json`, "utf8")) as Array<{ question_number: string; assets: Array<Record<string, unknown>>; parts?: Array<{ marks?: number }> }>;
    const crops = meta.map((_, i) => new Uint8Array(readFileSync(`${CROPS}/c${i}.pdf`)));
    const real = meta.map((q, i) => {
      const a = q.assets[0] as { width: number; height: number; meta: RenderItem["assets"][number]["meta"] };
      const marks = (q.parts ?? []).reduce((s, p) => s + (p.marks ?? 0), 0) || 4;
      return mk(i + 1, { marks, question_number: q.question_number, assets: [{ path: `c${i}.pdf`, kind: "page_crop", mime: "application/pdf", part_id: null, page: 1, bbox: null, width: a.width, height: a.height, meta: a.meta }] });
    });
    const write = async (name: string, d: RenderData, c: Array<Uint8Array | null>, o: Partial<Parameters<typeof buildPaperPdf>[1]> = {}) =>
      writeFileSync(`${OUT}/${name}.pdf`, await buildPaperPdf(d, { watermark: false, institution: null, crops: c, ...o }));
    await write("maths-cambridge", paper(real, { title: "0580 extended practice" }), crops);
    await write("maths-edexcel", paper(real.slice(0, 6), { board: "Pearson Edexcel", qual: "Pearson Edexcel International GCSE", title: "Mathematics A practice" }), crops.slice(0, 6));
    await write("maths-free", paper(real.slice(0, 5)), crops.slice(0, 5), { watermark: true });
    await write("science-physics", paper(real.slice(0, 5), { subject: "Physics", title: "Physics forces and motion" }), crops.slice(0, 5));
    await write("economics", paper(real.slice(3, 8), { subject: "Economics", title: "Economics demand and supply" }), crops.slice(3, 8));
    await write("worksheet-maths", paper(real.slice(4, 9), { kind: "worksheet", title: "Algebra worksheet" }), crops.slice(4, 9));
    await write("teacher-copy", paper(real.slice(0, 3)), crops.slice(0, 3), { copy: "teacher" });
    const remark = real.slice(0, 4).map((r, i) => (i === 1 ? { ...r, marks: 6, natural_marks: 4, marks_override: 6 } : r));
    await write("remarked", paper(remark), crops.slice(0, 4));
    const mcqCrop = await fakeMcq();
    const mcq = Array.from({ length: 40 }, (_, i) => mk(i + 1, { type: "multiple_choice", marks: 1, answers: [{ part_id: null, type: "mcq_key", value: "ABCD"[i % 4]! }] }, 96));
    await write("mcq40", paper(mcq, { subject: "Physics", title: "Physics multiple choice" }), mcq.map(() => mcqCrop));
    const ai = (n: number, stem: string, parts: Array<{ label: string; text: string; marks: number }>, marks: number): RenderItem => ({
      ...mk(n, { marks, assets: [], question_id: null, type: null }),
      ai: { content: { v: 1, stem, parts, based_on: "0580 paper 4" }, answers: { v: 1, entries: [] }, mark_scheme: { v: 1, entries: [] } },
    });
    const aiItems = [
      real[0]!,
      ai(2, "A car travels 150 km in 2 hours 30 minutes. It then continues for 90 km at 72 km/h.", [{ label: "a", text: "Work out the average speed for the first part of the journey.", marks: 2 }, { label: "b", text: "Work out the total time for the whole journey, in hours and minutes.", marks: 3 }], 5),
      ai(3, "Which number is prime?\nA  21\nB  23\nC  27\nD  33", [], 1),
      real[1]!,
    ];
    await write("ai-questions", paper(aiItems, { title: "Mixed practice with AI questions" }), [crops[0]!, null, null, crops[1]!]);
    const plan = resolveBranding(Object.values(FEATURE), { institution: "Dhaka Grammar School", accent: "#0b6e4f", footer: { left: "{institution}", centre: "", right: "Page {page} of {pages}" } });
    await write("branding-institution", paper(real.slice(5, 8), { title: "Mock exam" }), crops.slice(5, 8), { institution: "Dhaka Grammar School", branding: { plan, logo: null, watermarkImage: null } });
    await write("branding-edexcel", paper(real.slice(5, 8), { title: "Mock exam", board: "Pearson Edexcel" }), crops.slice(5, 8), { institution: "Dhaka Grammar School", branding: { plan, logo: null, watermarkImage: null } });
  });
});

async function fakeMcq(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([485, 96]);
  page.drawText("Which quantity is a vector?", { x: 2, y: 84, size: 10.5, font });
  ["A  mass", "B  speed", "C  force", "D  energy"].forEach((t, i) => page.drawText(t, { x: 2, y: 64 - i * 16, size: 10.5, font }));
  return doc.save();
}
