import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildPaperPdf } from "../render";
import type { RenderData, RenderItem } from "../types";

/** A fake crop: one PDF page per segment, sized in points like the real assets. */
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

function item(n: number, extra: Partial<RenderItem> = {}): RenderItem {
  return {
    position: n,
    question_id: `00000000-0000-0000-0000-00000000000${n}`,
    part_ids: null,
    marks: 3,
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
    parts: [{ id: `p${n}`, label: `${n + 4}(a)`, marks: 3, parent_id: null }],
    mark_scheme: [{ part_id: `p${n}`, content: { v: 1, blocks: [{ type: "paragraph", inlines: [{ type: "text", text: "x = 7 cao" }] }] }, marks: 3, guidance: null }],
    answers: [],
    ...extra,
  };
}

function data(items: RenderItem[], title = "0580 algebra practice"): RenderData {
  return {
    paper: {
      id: "11111111-1111-1111-1111-111111111111",
      title,
      status: "draft",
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

describe("buildPaperPdf", () => {
  it("renders a cover, the question pages and a teacher section", async () => {
    const crops = [await fixtureCrop([[485, 300], [485, 520]]), await fixtureCrop([[485, 640]]), null];
    const mcq = item(2, {
      type: "multiple_choice",
      marks: 1,
      answers: [{ part_id: "p2", type: "mcq_key", value: "B" }],
      mark_scheme: [],
    });
    const d = data([item(1), mcq, item(3, { mark_scheme: [] })]);

    const student = await PDFDocument.load(await buildPaperPdf(d, { watermark: true, institution: null, teacher: false, crops }));
    // cover + (300 + 520 can't share a page) + 640 with the placeholder + the closing line on its own page, then a blank page for double-sided printing
    expect(student.getPageCount()).toBe(6);
    expect(student.getTitle()).toBe("0580 algebra practice");
    for (const p of student.getPages()) {
      expect(p.getWidth()).toBeCloseTo(595.28);
      expect(p.getHeight()).toBeCloseTo(841.89);
    }

    const teacher = await PDFDocument.load(await buildPaperPdf(d, { watermark: false, institution: "Dhaka Grammar", teacher: true, crops }));
    expect(teacher.getPageCount()).toBeGreaterThanOrEqual(student.getPageCount());
    expect(teacher.getAuthor()).toBe("Dhaka Grammar");
  });

  it("survives titles and mark schemes the standard fonts can't encode", async () => {
    const crops = [await fixtureCrop([[485, 200]])];
    const odd = item(1, {
      mark_scheme: [{ part_id: null, content: { v: 1, blocks: [{ type: "paragraph", inlines: [{ type: "text", text: "বাংলা ≤ π √2 → ✓" }] }] }, marks: 1, guidance: "allow ±0.1" }],
    });
    const bytes = await buildPaperPdf(data([odd], "পরীক্ষা ≤ test — ১"), { watermark: true, institution: null, teacher: true, crops });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
  });

  it("flows many questions over many pages", async () => {
    const crop = await fixtureCrop([[485, 260]]);
    const items = Array.from({ length: 12 }, (_, i) => item(i + 1));
    const doc = await PDFDocument.load(await buildPaperPdf(data(items), { watermark: true, institution: null, teacher: false, crops: items.map(() => crop) }));
    // 12 × 260pt crops, two per page: cover + 6 pages = 7, odd, so a blank page makes it 8
    expect(doc.getPageCount()).toBe(8);
  });
});
