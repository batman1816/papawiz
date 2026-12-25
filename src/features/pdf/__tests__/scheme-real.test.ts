/**
 * Dumps the text rows of real stored mark schemes (fetched from the bank, kept outside the repo) so they can be read
 * next to the original documents. Runs only when SCHEME_REAL names a folder of sample JSON files:
 *   SCHEME_REAL=/tmp/samples SCHEME_REAL_OUT=/tmp/out.txt npx vitest run src/features/pdf/__tests__/scheme-real.test.ts
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSchemeBlock } from "../scheme";
import { runsPlain } from "../rich";
import type { RenderItem } from "../types";

const DIR = process.env.SCHEME_REAL;
const run = DIR && existsSync(DIR) ? describe : describe.skip;

type Sample = { g: string[]; key: string; question_number: string; total_marks: number | null; parts: RenderItem["parts"]; mark_scheme: RenderItem["mark_scheme"]; answers: RenderItem["answers"] };

run("real mark schemes as text rows", () => {
  it("builds rows for every sample without throwing", () => {
    const files = readdirSync(DIR!).filter((f) => f.endsWith(".json")).sort();
    const out: string[] = [];
    for (const f of files) {
      const s = JSON.parse(readFileSync(join(DIR!, f), "utf8")) as Sample;
      const item: RenderItem = {
        position: 1, question_id: "00000000-0000-0000-0000-000000000001", part_ids: null, marks: s.total_marks ?? 0, natural_marks: s.total_marks ?? 0, marks_override: null, locked: false,
        question_number: s.question_number, source: null, type: "structured", difficulty: "medium", assets: [], parts: s.parts, mark_scheme: s.mark_scheme, answers: s.answers,
      };
      const b = buildSchemeBlock(item, 1);
      out.push(`==== ${f} ${s.g.join(" / ")} ${s.key} Q${s.question_number}`);
      for (const r of b.rows) {
        const t = (ps: Array<{ runs: Parameters<typeof runsPlain>[0] }>) => ps.map((p) => runsPlain(p.runs)).join(" ~ ");
        out.push(`  [${r.q}] marks=${r.marks} | ${t(r.answer)}  ||  ${t(r.guidance)}`);
      }
      expect(b.rows.length).toBeGreaterThan(0);
    }
    if (process.env.SCHEME_REAL_OUT) writeFileSync(process.env.SCHEME_REAL_OUT, out.join("\n"));
  });
});
