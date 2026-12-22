/**
 * Builds sample PDFs of the mark scheme and the teacher copy for looking at them next to the real documents.
 * Runs only when SCHEME_OUT names a folder (and SCHEME_FIX the folder with crop fixtures cut from real PDFs):
 *   SCHEME_OUT=/tmp/out SCHEME_FIX=/tmp/fixtures npx vitest run src/features/pdf/__tests__/scheme-samples.test.ts
 */
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildPaperPdf } from "../render";
import type { RenderData, RenderItem } from "../types";
import { FEATURE, resolveBranding } from "@/features/branding/resolve";

const OUT = process.env.SCHEME_OUT;
const FIX = process.env.SCHEME_FIX;
const run = OUT && FIX ? describe : describe.skip;

const para = (...t: string[]) => ({ v: 1, blocks: t.map((x) => ({ type: "paragraph", inlines: [{ type: "text", text: x }] })) });
const tex = (...parts: Array<string | { tex: string }>) => ({
  v: 1,
  blocks: [{ type: "paragraph", inlines: parts.map((p) => (typeof p === "string" ? { type: "text", text: p } : { type: "math", tex: p.tex })) }],
});

async function questionCrop(h: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const page = doc.addPage([485, h]);
  page.drawText("Work out the value of x.", { x: 2, y: h - 12, size: 11, font });
  page.drawRectangle({ x: 0, y: 0, width: 485, height: h, borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
  page.drawText("[3]", { x: 465, y: 6, size: 11, font });
  return doc.save();
}

function qAsset(i: number) {
  return { path: `qa/q-${i}.pdf`, kind: "page_crop", mime: "application/pdf", part_id: null, page: 5, bbox: null, width: 485, height: 200, meta: { number_x_pt: 49.6, segments: [{ page: 5, bbox: [72, 60, 557, 260], w_pt: 485, h_pt: 200 }] } };
}

function msAsset(name: string) {
  const meta = JSON.parse(readFileSync(join(FIX!, `${name}.json`), "utf8"));
  return { path: `qa/${name}-ms.pdf`, kind: "mark_scheme_crop", mime: "application/pdf", part_id: null, page: null, bbox: null, width: null, height: null, meta };
}

function item(n: number, extra: Partial<RenderItem> = {}): RenderItem {
  return {
    position: n,
    question_id: `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`,
    part_ids: null,
    marks: 3,
    natural_marks: 3,
    marks_override: null,
    locked: false,
    question_number: String(n),
    source: { year: 2023, series: "May/Jun", paper: "4", variant: "2", component: "42" },
    type: "structured",
    difficulty: "medium",
    assets: [qAsset(n)],
    parts: [],
    mark_scheme: [],
    answers: [],
    ...extra,
  };
}

function data(items: RenderItem[], subject = "Mathematics", code = "0580", title = "Practice paper 4"): RenderData {
  return {
    paper: { id: "11111111-1111-1111-1111-111111111111", title, status: "draft", kind: "exam", total_marks: 0, target_marks: null, duration_minutes: 120, instructions: null, created_at: "2026-12-20T10:00:00Z", user_id: "22222222-2222-2222-2222-222222222222", request: {} },
    syllabus: { code, title: subject, subject, qualification: "Cambridge IGCSE", board: "Cambridge International", board_short: "Cambridge", version: "2025-2027" },
    items,
  };
}

const mcq = (n: number, key: string): RenderItem => item(n, { type: "multiple_choice", marks: 1, natural_marks: 1, assets: [], parts: [], mark_scheme: [], answers: [{ part_id: null, type: "mcq_key", value: key }] });

function mathsText(n: number): RenderItem {
  return item(n, {
    marks: 8,
    natural_marks: 8,
    question_number: "4",
    parts: [
      { id: `a${n}`, label: "4(a)", marks: 3, parent_id: null },
      { id: `bi${n}`, label: "4(b)(i)", marks: 2, parent_id: null },
      { id: `bii${n}`, label: "4(b)(ii)", marks: 3, parent_id: null },
    ],
    mark_scheme: [
      { part_id: `a${n}`, content: tex({ tex: "\\frac{3}{5}" }, " cao nfww"), marks: 1, guidance: "B2 for $\\frac{72}{120}$ or $\\frac{x^2 + 3x}{2} = 60$\nor M1 for $360 \\div 5$ isw" },
      { part_id: `a${n}`, content: tex({ tex: "x^2 + 2x - 5 = 0" }), marks: 2, guidance: "M1 for substituting $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$\nA1 for $x = -1 \\pm \\sqrt{6}$" },
      { part_id: `bi${n}`, content: para("-10.5 and 5"), marks: 2, guidance: "B1 for each. SC1 for 10.5 and -5" },
      { part_id: `bii${n}`, content: tex("Area = ", { tex: "\\pi r^2 = \\pi \\times 6^2" }, ", angle ", { tex: "\\theta = 40^\\circ" }), marks: 3, guidance: "M2 for $\\frac{360 - 50}{360} \\times 2 \\times \\pi \\times 9$ oe\nor M1 for $\\frac{50}{360} \\times 2 \\times \\pi \\times 9$ oe" },
    ],
    answers: [],
  });
}

function physText(n: number): RenderItem {
  return item(n, {
    marks: 5,
    natural_marks: 5,
    question_number: "3",
    parts: [
      { id: `a${n}`, label: "3(a)", marks: 2, parent_id: null },
      { id: `b${n}`, label: "3(b)", marks: 3, parent_id: null },
    ],
    mark_scheme: [
      { part_id: `a${n}`, content: para("frequency = speed / wavelength", "f = v / \u03bb = 340 / 0.85"), marks: 1, guidance: null },
      { part_id: `a${n}`, content: para("400 Hz"), marks: 1, guidance: "allow 4.0 x 10^2 Hz\nignore units given as s^-1" },
      { part_id: `b${n}`, content: tex("E = ", { tex: "\\frac{1}{2} m v^2" }, " = 0.5 \u00d7 1200 \u00d7 25^2 = 3.75 \u00d7 10^5 J"), marks: 2, guidance: "owtte" },
      { part_id: `b${n}`, content: para("Kinetic energy transfers to thermal energy (in the brakes)"), marks: 1, guidance: null },
    ],
  });
}

function econText(n: number): RenderItem {
  return item(n, {
    marks: 6,
    natural_marks: 6,
    question_number: "2",
    parts: [{ id: `a${n}`, label: "2(a)", marks: 2, parent_id: null }, { id: `b${n}`, label: "2(b)", marks: 4, parent_id: null }],
    mark_scheme: [
      { part_id: `a${n}`, content: para("Definition of opportunity cost (1): the next best alternative given up", "Example (1)"), marks: 2, guidance: null },
      { part_id: `b${n}`, content: para("Analysis: higher price leads to a fall in quantity demanded (1) / demand is price elastic (1)", "Evaluation: depends on the time period (1); depends on availability of substitutes (1)"), marks: 4, guidance: "Level marking: award the best fit" },
    ],
  });
}

function aiItem(n: number): RenderItem {
  return item(n, {
    question_id: null,
    ai_question_id: `aaaaaaaa-0000-0000-0000-0000000000${n}`,
    marks: 4,
    natural_marks: 4,
    assets: [],
    ai: {
      content: { v: 1, stem: "A ball is thrown upwards at $12\\ \\text{m/s}$.", parts: [{ label: "a", text: "Find the time to reach the top.", marks: 2 }, { label: "b", text: "Find the maximum height.", marks: 2 }] },
      answers: { v: 1, entries: [{ part: "a", text: "1.2 s" }, { part: "b", text: "7.3 m" }] },
      mark_scheme: { v: 1, entries: [{ part: "a", text: "M1 for $t = \\frac{v}{g} = \\frac{12}{9.8}$", marks: 1 }, { part: "a", text: "A1 for 1.2 s", marks: 1 }, { part: "b", text: "M1 for $h = \\frac{v^2}{2g}$; A1 for 7.3 m", marks: 2 }] },
      worked_solution: { v: 1, steps: [{ part: "a", text: "t = v/g = 12 / 9.8 = 1.22 s" }], final: [{ part: "a", text: "1.2 s" }] },
    },
  });
}

async function save(name: string, bytes: Uint8Array) {
  mkdirSync(OUT!, { recursive: true });
  writeFileSync(join(OUT!, `${name}.pdf`), bytes);
}

const base = { watermark: false, institution: null };

async function msCrops(items: RenderItem[]): Promise<Array<Uint8Array | null>> {
  return items.map((it) => {
    const a = it.assets.find((x) => x.kind === "mark_scheme_crop");
    return a ? new Uint8Array(readFileSync(join(FIX!, a.path.replace(/^qa\//, "").replace("-ms.pdf", ".pdf")))) : null;
  });
}
async function qCrops(items: RenderItem[]): Promise<Array<Uint8Array | null>> {
  return Promise.all(items.map(async (it) => (it.assets.some((a) => a.kind === "page_crop") ? await questionCrop(200) : null)));
}

async function both(name: string, d: RenderData, opts: Partial<Parameters<typeof buildPaperPdf>[1]> = {}) {
  const crops = await qCrops(d.items);
  const ms = await msCrops(d.items);
  const b = await buildPaperPdf(d, { ...base, ...opts, copy: "markscheme", crops, msCrops: ms });
  await save(`${name}-markscheme`, b);
  const t = await buildPaperPdf(d, { ...base, ...opts, copy: "teacher", crops, msCrops: ms });
  await save(`${name}-teacher`, t);
  return { ms: await PDFDocument.load(b), teacher: await PDFDocument.load(t) };
}

run("scheme samples", () => {
  it("maths with the board's rows as artwork", async () => {
    const items = [item(1, { assets: [qAsset(1), msAsset("math_q1")], marks: 14 }), item(2, { assets: [qAsset(2), msAsset("math_q2")], marks: 14 }), item(3, { assets: [qAsset(3), msAsset("math_q3")], marks: 14 }), mathsText(4)];
    const r = await both("maths-crops", data(items));
    expect(r.ms.getPageCount()).toBeGreaterThan(3);
  });
  it("maths from stored text", async () => {
    const items = [mathsText(1), mathsText(2), mathsText(3)];
    await both("maths-text", data(items));
  });
  it("physics with a landscape crop and text", async () => {
    const items = [item(1, { assets: [qAsset(1), msAsset("phys_q1")], marks: 10 }), physText(2)];
    await both("physics", data(items, "Physics", "0625"));
  });
  it("economics", async () => {
    const items = [item(1, { assets: [qAsset(1), msAsset("econ_q1")], marks: 4 }), econText(2)];
    await both("economics", data(items, "Economics", "0455"));
  });
  it("multiple choice, 40 questions", async () => {
    const keys = "ADCBDDCBCDACCCABCBDDCBAADBCDABCDCADBBCAD";
    await both("mcq-40", data(Array.from({ length: 40 }, (_, i) => mcq(i + 1, keys[i]!)), "Biology", "0610", "Biology multiple choice"));
  });
  it("custom branding: institution, accent colour, own header and footer", async () => {
    const branding = { plan: resolveBranding(Object.values(FEATURE), { accent: "#1d4ed8", institution: "Dhaka Grammar School", header: { left: "Dhaka Grammar School", right: "Mock exam" }, footer: { left: "Mark scheme", right: "Page {page} of {pages}" } }), logo: null, watermarkImage: null };
    await both("branded", data([mathsText(1), mcq(2, "C")]), { institution: "Dhaka Grammar School", branding });
  });
  it("one question paper", async () => {
    await both("one-question", data([mathsText(1)]));
  });
  it("mixed: multiple choice, text, AI-made, re-marked", async () => {
    const items = [mcq(1, "B"), mcq(2, "D"), mathsText(3), aiItem(4), { ...physText(5), marks: 3, marks_override: 3, natural_marks: 5 }, mcq(6, "A")];
    await both("mixed", data(items, "Physics", "0625", "Mixed practice"), { watermark: true });
  });
});
