import { describe, expect, it } from "vitest";
import { buildSchemeBlock } from "../scheme";
import { schemeTextRows } from "../scheme-text";
import { runsPlain, textParas } from "../rich";
import type { RenderItem } from "../types";

const item = (over: Partial<RenderItem> = {}): RenderItem => ({
  position: 1, question_id: "00000000-0000-0000-0000-000000000001", part_ids: null, marks: 5, natural_marks: 5, marks_override: null, locked: false,
  question_number: "4", source: null, type: "structured", difficulty: "medium", assets: [], answers: [], mark_scheme: [],
  parts: [{ id: "a", label: "4(a)", marks: 2 }, { id: "b", label: "4(b)", marks: 3 }] as RenderItem["parts"], ...over,
});
const lines = (...t: string[]) => t.flatMap((x) => textParas(x));
const shown = (t: ReturnType<typeof schemeTextRows>) => t.rows.map((r) => ({ label: r.label, marks: r.marks, answer: r.answer.map((p) => runsPlain(p.runs)).join(" ~ ") }));

describe("mark scheme fallback", () => {
  it("lists every part with its marks when nothing is stored", () => {
    const b = buildSchemeBlock(item(), 7);
    expect(b.rows.map((r) => [r.q, r.marks])).toEqual([["7(a)", "2"], ["7(b)", "3"]]);
  });

  it("drops the next table's header, written-out marks and does not read (so) as a part", () => {
    const t = schemeTextRows(
      lines("4(a) the pitch rises; 1mark [1]", "(so) the wave is shorter [1]", "4(b) B Bonded warehouse Question State one reason why they keep minutes. Mark Number Answer"),
      { original: "4", parts: item().parts },
    );
    expect(shown(t)).toEqual([
      { label: "(a)", marks: 2, answer: "the pitch rises; ~ (so) the wave is shorter" },
      { label: "(b)", marks: 3, answer: "B Bonded warehouse" },
    ]);
  });

  it("says so when the maths lost its symbols", () => {
    const t = schemeTextRows(lines("4(a) AD = \uf0e9 5 15 \uf0f9 M1 [2]"), { original: "4", parts: item().parts });
    expect(t.rows[0]!.damaged).toBe(true);
  });
});
