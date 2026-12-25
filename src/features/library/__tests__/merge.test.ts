import { describe, expect, it } from "vitest";
import { matchSubjects, mergeYears, paperName } from "../merge";

const bank = (year: number, series: string, paper: string, variant: string | null = "2") => ({ id: `${year}${series}${paper}`, year, series, paper_number: paper, variant, questions: 10, marks: 70 });
const file = (id: string, kind: "question_paper" | "mark_scheme" | "grade_thresholds", year: number, series: string, paper: string | null, variant: string | null = "2") => ({ id, kind, year, series, paper_number: paper, variant, file_name: `${id}.pdf` });

describe("one list of papers", () => {
  it("joins a paper's questions with its PDFs, newest first", () => {
    const r = mergeYears(
      [bank(2023, "May/Jun", "2"), bank(2023, "May/Jun", "4"), bank(2024, "Oct/Nov", "4"), bank(2024, "May/Jun", "4")],
      [file("ms", "mark_scheme", 2023, "May/Jun", "4"), file("qp", "question_paper", 2023, "May/Jun", "4"), file("only", "question_paper", 2019, "May/Jun", "1"), file("gt", "grade_thresholds", 2023, "May/Jun", null, null)],
    );
    expect(r.map((y) => y.year)).toEqual([2024, 2023, 2019]);
    expect(r[0]!.sessions.map((s) => s.series)).toEqual(["Oct/Nov", "May/Jun"]);
    const s = r[1]!.sessions[0]!;
    expect(s.papers.map((p) => p.paper)).toEqual(["2", "4"]);
    expect(s.papers[1]!.files.map((f) => f.id)).toEqual(["qp", "ms"]);
    expect(s.extras.map((f) => f.id)).toEqual(["gt"]);
    expect(r[2]!.sessions[0]!.papers[0]!.bank).toBeNull();
  });
  it("names papers the way students do", () => {
    expect(paperName("0580", "4", "2")).toBe("Paper 42");
    expect(paperName("4MA1", "1H", "R")).toBe("Paper 1HR");
    expect(paperName("4MA1", "1H", null)).toBe("Paper 1H");
    expect(paperName("YMA01", "WMA11", null)).toBe("WMA11");
    expect(paperName("YMA01", "WMA11", "A")).toBe("WMA11 (A)");
  });
  it("finds subjects by name, code, board or level", () => {
    const items = [
      { code: "0580", subject: "Mathematics", qual: "Cambridge IGCSE", board: "Cambridge" },
      { code: "4MA1", subject: "Mathematics A", qual: "Pearson Edexcel International GCSE", board: "Edexcel" },
      { code: "0417", subject: "Information and Communication Technology", qual: "Cambridge IGCSE", board: "Cambridge" },
    ];
    expect(matchSubjects(items, "maths").map((i) => i.code)).toEqual(["0580", "4MA1"]);
    expect(matchSubjects(items, "edexcel math").map((i) => i.code)).toEqual(["4MA1"]);
    expect(matchSubjects(items, "ict").map((i) => i.code)).toEqual(["0417"]);
    expect(matchSubjects(items, "05").map((i) => i.code)).toEqual(["0580"]);
    expect(matchSubjects(items, "zzz")).toEqual([]);
  });
});
