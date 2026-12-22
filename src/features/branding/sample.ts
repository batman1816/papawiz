/** A small made-up paper for the "preview pdf" button and for tests: no database, no storage. Server side only. */
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { RenderData, RenderItem } from "@/features/pdf/types";

export async function sampleCrop(height: number, label: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const page = doc.addPage([485, height]);
  page.drawText(label, { x: 2, y: height - 14, size: 11.5, font });
  page.drawText("Work out the value of x. Show all your working.", { x: 2, y: height - 32, size: 11, font });
  for (let i = 0; i < Math.floor((height - 70) / 22); i++) {
    page.drawLine({ start: { x: 2, y: height - 60 - i * 22 }, end: { x: 470, y: height - 60 - i * 22 }, thickness: 0.4, color: rgb(0.6, 0.6, 0.6) });
  }
  page.drawText("[3]", { x: 455, y: 6, size: 11, font });
  return doc.save();
}

function item(n: number): RenderItem {
  return {
    position: n,
    question_id: `00000000-0000-4000-8000-00000000000${n}`,
    part_ids: null,
    marks: 3,
    natural_marks: 3,
    marks_override: null,
    locked: false,
    question_number: String(n),
    source: { year: 2024, series: "May/Jun", paper: "4", variant: "2", component: "42" },
    type: "structured",
    difficulty: "medium",
    assets: [
      {
        path: `qa/sample-${n}.pdf`,
        kind: "page_crop",
        mime: "application/pdf",
        part_id: null,
        page: 3,
        bbox: null,
        width: 485,
        height: 200,
        meta: { number_x_pt: 49.6, segments: [{ page: 3, bbox: [72, 60, 557, 260], w_pt: 485, h_pt: 200 }] },
      },
    ],
    parts: [],
    mark_scheme: [{ part_id: null, content: { v: 1, blocks: [{ type: "paragraph", inlines: [{ type: "text", text: "M1 for substituting; A1 for x = 7" }] }] }, marks: 3, guidance: null }],
    answers: [],
  };
}

export function sampleData(kind: "exam" | "worksheet", userId: string): RenderData {
  return {
    paper: {
      id: "00000000-0000-4000-8000-000000000999",
      title: kind === "worksheet" ? "Algebra warm-up" : "Algebra practice paper",
      status: "draft",
      kind,
      total_marks: 12,
      target_marks: 12,
      duration_minutes: 45,
      instructions: null,
      created_at: new Date().toISOString(),
      user_id: userId,
      request: {},
    },
    syllabus: { code: "0580", title: "Mathematics", subject: "Mathematics", qualification: "Cambridge IGCSE", board: "Cambridge International", board_short: "Cambridge", version: "2025-2027" },
    items: [1, 2, 3, 4].map(item),
  };
}

export async function sampleCrops(count: number): Promise<Uint8Array[]> {
  return Promise.all(Array.from({ length: count }, (_, i) => sampleCrop(190 + (i % 2) * 40, `${i + 1}  Sample question text sits here.`)));
}
