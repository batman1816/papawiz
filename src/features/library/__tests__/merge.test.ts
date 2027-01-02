import { describe, expect, it } from "vitest";
import { keyPlace, matchSubjects, mergeYears, paperKey, paperName, sessionKey } from "../merge";

const file = (id: string, kind: "question_paper" | "mark_scheme" | "grade_thresholds", year: number, series: string, paper: string | null, variant: string | null = "2") => ({ id, kind, year, series, paper_number: paper, variant, file_name: `${id}.pdf` });

describe("one list of papers", () => {
  it("groups the PDFs by year, session and paper, newest first", () => {
    const r = mergeYears(
      [file("a", "question_paper", 2024, "May/Jun", "4"), file("b", "question_paper", 2024, "Oct/Nov", "4"), file("c", "question_paper", 2023, "May/Jun", "2"), file("ms", "mark_scheme", 2023, "May/Jun", "4"), file("qp", "question_paper", 2023, "May/Jun", "4"), file("only", "question_paper", 2019, "May/Jun", "1"), file("gt", "grade_thresholds", 2023, "May/Jun", null, null)],
    );
    expect(r.map((y) => y.year)).toEqual([2024, 2023, 2019]);
    expect(r[0]!.sessions.map((s) => s.series)).toEqual(["Oct/Nov", "May/Jun"]);
    const s = r[1]!.sessions[0]!;
    expect(s.papers.map((p) => p.paper)).toEqual(["2", "4"]);
    expect(s.papers[1]!.files.map((f) => f.id)).toEqual(["qp", "ms"]);
    expect(s.extras.map((f) => f.id)).toEqual(["gt"]);
    expect(mergeYears([])).toEqual([]);
  });
  it("names papers the way students do", () => {
    expect(paperName("0580", "4", "2")).toBe("Paper 42");
    expect(paperName("4MA1", "1H", "R")).toBe("Paper 1HR");
    expect(paperName("4MA1", "1H", null)).toBe("Paper 1H");
    expect(paperName("YMA01", "WMA11", null)).toBe("WMA11");
    expect(paperName("YMA01", "WMA11", "A")).toBe("WMA11 (A)");
    expect(paperName("YMA01", "6666", null)).toBe("C4 (6666)");
    expect(paperName("YPH11", "6PH01", null)).toBe("6PH01");
    expect(paperName("YAC11", "6001", null)).toBe("6001");
    expect(paperName("4PH1", "1P", "4PH0")).toBe("Paper 1P (4PH0)");
    expect(paperName("0606", "6", "1")).toBe("Paper 61");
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

  it("writes a paper's key exactly like the database does", () => {
    expect(paperKey("0625", 2023, "May/Jun", "4", "2")).toBe("0625|2023|May/Jun|4|2");
    expect(paperKey("4ma1", 2024, "Jan", " 1h ", "r")).toBe("4MA1|2024|Jan|1H|R");
    expect(paperKey("WMA11", 2022, "Oct/Nov", "WMA11", null)).toBe("WMA11|2022|Oct/Nov|WMA11|");
    expect(sessionKey("0625", 2023, "May/Jun")).toBe("0625|2023|May/Jun");
  });

  it("turns a key back into words and a way to its list", () => {
    expect(keyPlace("0625|2023|May/Jun|4|2")).toEqual({ name: "0625 paper 42, May / June 2023", href: "/past-papers/0625?year=2023#s-2023-May/Jun" });
    expect(keyPlace("4MA1|2024|Jan|1H|").name).toBe("4MA1 paper 1H, January 2024");
  });
});
