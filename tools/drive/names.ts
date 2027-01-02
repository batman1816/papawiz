/**
 * What every collected file is, and the name it gets on the Drive. Uses the site's own name reader, so a file that is sorted
 * here is understood by the site and by the automatic check in exactly the same way.
 *   node tools/drive/names.ts < [{path, hint?}]  > [{path, name, folder, code, year, series, kind, paper, variant} | {path, why}]
 * `hint`: the course code on the cover, for files whose name doesn't have one.
 */
import { readFileSync } from "node:fs";
import { KIND_LABEL, missingDetails, parsePaperName, type ParsedName } from "../../src/features/library/parse-name.ts";

type Row = { path: string; hint?: string };
type Catalogue = Record<string, { level: string; subject: string }>;
const catalogue = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Catalogue;
const known = { has: (code: string) => code in catalogue };

const MONTH: Record<string, string> = { Jan: "January", "Feb/Mar": "March", "May/Jun": "June", "Oct/Nov": "November" };
const ENDING: Record<string, string> = { question_paper: "QP", mark_scheme: "MS", insert: "Insert", examiner_report: "Examiner Report", grade_thresholds: "Grade Boundaries" };
const LEVEL: Record<string, string> = { "International GCSE": "Edexcel International GCSE", "Advanced Level": "Edexcel International A Level" };

const same = (a: ParsedName, b: ParsedName) => (["code", "year", "series", "kind", "paper", "variant"] as const).every((k) => a[k] === b[k]);

function sort({ path, hint }: Row) {
  const parts = path.split("/");
  const file = parts.at(-1)!;
  let p: ParsedName, name: string;
  if (parts[0] === "CAIE") {
    p = parsePaperName(file, [], known);
    name = file;
  } else {
    // "(2013 syllabus)" is the index's own remark, and a year too many
    const folders = [LEVEL[parts[1]!] ?? parts[1]!, parts[2]!, parts[3]!.replace(/\(.*?syllabus\)/, ""), ...(parts.length > 5 ? [parts[4]!] : [])];
    p = parsePaperName(hint ? `${hint} ${file}` : file, folders, known);
    if (!p.code) return { path, why: "no course code" };
    if (!p.paper) return { path, why: "no paper number" };
    const old = /^4[A-Z]{2}0/.exec(p.variant ?? "")?.[0];
    const variant = old ? p.variant!.slice(4) : (p.variant ?? "");
    const unit = /^(W[A-Z]{2}\d\d|6[A-Z]{2}\d\d|6\d{3})$/.test(p.paper);
    const title = unit ? `${p.paper}${variant ? ` 01${variant}` : ""}` : `${old ?? (p.code === "YLA11" ? "YLA1" : p.code)} ${p.paper.length === 1 ? "0" : ""}${p.paper}${variant}`;
    name = `${title} ${MONTH[p.series ?? ""]} ${p.year} ${ENDING[p.kind] ?? "other"}.pdf`;
  }
  if (!p.code) return { path, why: "no course code" };
  if (p.kind === "other" || !(p.kind in KIND_LABEL)) return { path, why: "not a paper of a session" };
  const missing = missingDetails({ syllabus_id: p.code, year: p.year, series: p.series });
  if (missing.length) return { path, why: `no ${missing.join(", ")}` };
  const again = parsePaperName(name, [], known);
  if (!same(p, again)) return { path, why: `the name "${name}" would be read differently: ${JSON.stringify(again)}` };
  const s = catalogue[p.code]!;
  return { path, name, folder: `${s.level}/${s.subject} (${p.code})`, ...p };
}

const rows = JSON.parse(readFileSync(0, "utf8")) as Row[];
process.stdout.write(JSON.stringify(rows.map(sort)));
