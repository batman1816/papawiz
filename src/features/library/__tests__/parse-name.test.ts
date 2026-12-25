import { describe, expect, it } from "vitest";
import { missingDetails, parsePaperName } from "../parse-name";

const p = (name: string, folders: string[] = []) => {
  const r = parsePaperName(name, folders);
  return [r.code, r.year, r.series, r.kind, r.paper, r.variant];
};

describe("reading a paper's details from its name", () => {
  it.each([
    ["0580_s23_qp_42.pdf", ["0580", 2023, "May/Jun", "question_paper", "4", "2"]],
    ["9702_w21_ms_11.pdf", ["9702", 2021, "Oct/Nov", "mark_scheme", "1", "1"]],
    ["0478_m22_in_22.pdf", ["0478", 2022, "Feb/Mar", "insert", "2", "2"]],
    ["0625_s22_gt.pdf", ["0625", 2022, "May/Jun", "grade_thresholds", null, null]],
    ["9709_s20_qp_12 (1).pdf", ["9709", 2020, "May/Jun", "question_paper", "1", "2"]],
    ["4ma1-1h-que-20230519.pdf", ["4MA1", 2023, "May/Jun", "question_paper", "1H", null]],
    ["4CH1_1CR_rms_20220825.pdf", ["4CH1", 2022, "May/Jun", "mark_scheme", "1C", "R"]],
    ["wma11-01-que-20240111.pdf", ["YMA01", 2024, "Jan", "question_paper", "WMA11", null]],
    ["wma11-01a-que-20230516.pdf", ["YMA01", 2023, "May/Jun", "question_paper", "WMA11", "A"]],
    ["wph14-01-rms-20230302.pdf", ["YPH11", 2023, "Jan", "mark_scheme", "WPH14", null]],
    ["wbi12-01-rms-20240118.pdf", ["YBI11", 2023, "Oct/Nov", "mark_scheme", "WBI12", null]],
    ["WBS11 January 2024.pdf", ["YBS11", 2024, "Jan", "question_paper", "WBS11", null]],
    ["WBS11 2024 Jan source booklet.pdf", ["YBS11", 2024, "Jan", "insert", "WBS11", null]],
    ["4EA1 01R May 2024.pdf", ["4EA1", 2024, "May/Jun", "question_paper", "1", "R"]],
    ["June 2022 MS - Paper 4 (v2) 0625.pdf", ["0625", 2022, "May/Jun", "mark_scheme", "4", "2"]],
    ["0620 Oct Nov 2021 Paper 42 question paper.pdf", ["0620", 2021, "Oct/Nov", "question_paper", "4", "2"]],
  ])("%s", (name, want) => {
    expect(p(name)).toEqual(want);
  });

  it("uses the folders when the name says little", () => {
    expect(p("Paper 2.pdf", ["Papers", "4MB1", "2023", "January", "Mark Schemes"])).toEqual(["4MB1", 2023, "Jan", "mark_scheme", "2", null]);
    expect(p("qp.pdf", ["0610 Biology", "2022 May June"])).toEqual(["0610", 2022, "May/Jun", "question_paper", null, null]);
  });

  it("the name wins over the folder", () => {
    expect(p("0580_s23_ms_42.pdf", ["2019", "question papers"])).toEqual(["0580", 2023, "May/Jun", "mark_scheme", "4", "2"]);
  });

  it("does not invent anything", () => {
    expect(p("scan0001.pdf")).toEqual([null, null, null, "question_paper", null, null]);
    expect(p("notes 2023.pdf")).toEqual([null, 2023, null, "question_paper", null, null]);
    expect(missingDetails({ syllabus_id: null, year: 2023, series: null })).toEqual(["subject", "session"]);
  });
});
