import { describe, expect, it } from "vitest";
import { missingDetails, parsePaperName } from "../parse-name";

/** The codes in `syllabuses` on 26 Dec 2026. */
const CATALOGUE = new Set((
  "0417 0450 0452 0455 0478 0500 0580 0606 0610 0620 0625 1123 2210 2281 3204 4024 4037 5014 5054 5070 5090 7094 7115 7707 " +
  "8291 9084 9609 9618 9700 9701 9702 9706 9708 9709 9990 4AC1 4BA0 4BI1 4BS1 4CH1 4CM1 4EA1 4EB1 4EC1 4ET1 4HB1 4IT1 4MA1 4MB1 4PH1 4PM1 " +
  "YAC11 YBI11 YBS11 YCH11 YEC11 YFR01 YIT11 YLA11 YMA01 YPH11 YPS01 YSP01").split(" "));

const p = (name: string, folders: string[] = []) => {
  const r = parsePaperName(name, folders, CATALOGUE);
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

/** A whole path, the way it stands in a Drive. */
const at = (path: string) => {
  const folders = path.split("/");
  return p(folders.pop()!, folders);
};

describe("collections as people really keep them", () => {
  it.each([
    // the boards' own names in folders
    ["IGCSE/Mathematics A (4MA1)/2024/May June/4MA1_1H_que_20240516.pdf", ["4MA1", 2024, "May/Jun", "question_paper", "1H", null]],
    ["IAL/Mathematics/Jan 2025/WMA11-01-que-20250113.pdf", ["YMA01", 2025, "Jan", "question_paper", "WMA11", null]],
    ["4ch1-1cr-rms-20240822.pdf", ["4CH1", 2024, "May/Jun", "mark_scheme", "1C", "R"]],
    ["IAL/Further Maths/WST01-01-pef-20240307.pdf", ["YMA01", 2024, "Jan", "examiner_report", "WST01", null]],
    ["YLA1/2023/June/yla1-02-que-20230516.pdf", ["YLA11", 2023, "May/Jun", "question_paper", "2", null]],
    ["Edexcel IGCSE/Bangla/4ba0-01-que-20240702.pdf", ["4BA0", 2024, "May/Jun", "question_paper", "1", null]],
    ["0580_w21_qp_02.pdf", ["0580", 2021, "Oct/Nov", "question_paper", "2", null]],
    ["0580_s23_er.pdf", ["0580", 2023, "May/Jun", "examiner_report", null, null]],
    ["0580_s23_ci_42.pdf", ["0580", 2023, "May/Jun", "other", "4", "2"]],
    // a mark scheme that came out late stays with the session of its folder
    ["International GCSE/Mathematics A/2021 Nov/Mark-scheme/4MA1_1F_rms_20220224.pdf", ["4MA1", 2021, "Oct/Nov", "mark_scheme", "1F", null]],
    ["Advanced Level/Spanish/2021 Jan/Question-paper/WSP02_01_que_20210304.pdf", ["YSP01", 2021, "Jan", "question_paper", "WSP02", null]],
    ["Mark-scheme/UnusedMarkscheme-Unit6(WCH16)-January2022.pdf", ["YCH11", 2022, "Jan", "mark_scheme", "WCH16", "U"]],
    ["Markscheme-Unit4A(WMA14)-June2025.pdf", ["YMA01", 2025, "May/Jun", "mark_scheme", "WMA14", "A"]],
    ["International GCSE/Mathematics A (4MA1)/2023 Jun/Markscheme-Paper2RF-June2023.pdf", ["4MA1", 2023, "May/Jun", "mark_scheme", "2F", "R"]],
    // only names, no code anywhere
    ["Edexcel IGCSE Physics/2023/June/Paper 1P QP.pdf", ["4PH1", 2023, "May/Jun", "question_paper", "1P", null]],
    ["Edexcel/International GCSE (9-1)/Biology/Oct-Nov 23/2B MS.pdf", ["4BI1", 2023, "Oct/Nov", "mark_scheme", "2B", null]],
    ["Edexcel IGCSE/Maths A/2023/June/Paper 1 Higher QP.pdf", ["4MA1", 2023, "May/Jun", "question_paper", "1H", null]],
    ["IGCSE/Maths B/2022/Jan/Paper 2R.pdf", ["4MB1", 2022, "Jan", "question_paper", "2", "R"]],
    ["Pearson Edexcel International GCSE/English Language A/2023/June/Paper 1R Extracts Booklet.pdf", ["4EA1", 2023, "May/Jun", "insert", "1", "R"]],
    ["IAL/Pure Mathematics 1 January 2024 MS.pdf", ["YMA01", 2024, "Jan", "mark_scheme", "WMA11", null]],
    ["IAL/Mathematics/2023/June/P3 QP.pdf", ["YMA01", 2023, "May/Jun", "question_paper", "WMA13", null]],
    ["IAL/Maths/2023/June/FP2 MS.pdf", ["YMA01", 2023, "May/Jun", "mark_scheme", "WFM02", null]],
    ["IAL/Decision Mathematics 1/2023 January/MS.pdf", ["YMA01", 2023, "Jan", "mark_scheme", "WDM11", null]],
    ["Edexcel/International A Level/Physics/2023/Oct/Unit 4 Examiners’ Report.pdf", ["YPH11", 2023, "Oct/Nov", "examiner_report", "WPH14", null]],
    ["Cambridge IGCSE/Physics/2023/May June/Paper 42 QP.pdf", ["0625", 2023, "May/Jun", "question_paper", "4", "2"]],
    ["Cambridge IGCSE/Physics (0625)/s23/qp_42.pdf", ["0625", 2023, "May/Jun", "question_paper", "4", "2"]],
    ["CAIE/A Level/Mathematics/2023/Winter/Paper 12 MS.pdf", ["9709", 2023, "Oct/Nov", "mark_scheme", "1", "2"]],
    ["CIE O Level/Mathematics/2022/Nov/Paper 22 mark scheme.pdf", ["4024", 2022, "Oct/Nov", "mark_scheme", "2", "2"]],
    ["Edexcel IGCSE/Bangla/2023/June/Paper 1.pdf", ["4BA0", 2023, "May/Jun", "question_paper", "1", null]],
    ["Cambridge O Level/Bangladesh Studies/2023/June/Paper 12.pdf", ["7094", 2023, "May/Jun", "question_paper", "1", "2"]],
    // reports and grade boundaries: for one paper, or for the whole session
    ["IGCSE/Physics (4PH1)/2023/June/Paper 1P/Examiner Report.pdf", ["4PH1", 2023, "May/Jun", "examiner_report", "1P", null]],
    ["IGCSE/Physics (4PH1)/2023/June/Examiner Report.pdf", ["4PH1", 2023, "May/Jun", "examiner_report", null, null]],
    ["WMA11/2024/January/Principal Examiner Feedback.pdf", ["YMA01", 2024, "Jan", "examiner_report", "WMA11", null]],
    ["IGCSE/Physics (4PH1)/Nov 2023/GT.pdf", ["4PH1", 2023, "Oct/Nov", "grade_thresholds", null, null]],
    ["Edexcel/International GCSE/Chemistry/Nov 2023/Grade Boundaries.pdf", ["4CH1", 2023, "Oct/Nov", "grade_thresholds", null, null]],
    // second copies
    ["Edexcel IGCSE/Biology/Oct-Nov 23/2B MS (1).pdf", ["4BI1", 2023, "Oct/Nov", "mark_scheme", "2B", null]],
    ["Edexcel IGCSE/Biology/2023 Nov/Copy of 2B QP - Copy (2).pdf", ["4BI1", 2023, "Oct/Nov", "question_paper", "2B", null]],
  ])("%s", (path, want) => {
    expect(at(path)).toEqual(want);
  });
});

describe("the specification before ours", () => {
  it.each([
    ["Edexcel/International GCSE/Physics/2015 Jun/4PH0_1P_que_20150519.pdf", ["4PH1", 2015, "May/Jun", "question_paper", "1P", "4PH0"]],
    ["4PH0 1PR June 2015 MS.pdf", ["4PH1", 2015, "May/Jun", "mark_scheme", "1P", "4PH0R"]],
    ["4MA0 4H January 2014 QP.pdf", ["4MA1", 2014, "Jan", "question_paper", "4H", "4MA0"]],
    ["International GCSE/Chemistry (4CH0)/2016 Jan/Paper 2C.pdf", ["4CH1", 2016, "Jan", "question_paper", "2C", "4CH0"]],
    ["IAL/Physics/2019/June/WPH01_01_que_20190516.pdf", ["YPH11", 2019, "May/Jun", "question_paper", "WPH01", null]],
    ["WMA02 June 2016 MS.pdf", ["YMA01", 2016, "May/Jun", "mark_scheme", "WMA02", null]],
    ["Advanced Level/Chemistry/2011 Jan/Question-paper/Questionpaper-Unit1(6CH01)-January2011.pdf", ["YCH11", 2011, "Jan", "question_paper", "6CH01", null]],
    ["Advanced Level/Mathematics/2009 Jun/Mark-scheme/Markscheme-UnitC4(6666)-June2009.pdf", ["YMA01", 2009, "May/Jun", "mark_scheme", "6666", null]],
    ["Advanced Level/Accounting/2011 Jun/Question-paper/Questionpaper-Unit1(6001)-June2011.pdf", ["YAC11", 2011, "May/Jun", "question_paper", "6001", null]],
    ["6677 January 2012 Examiner Report.pdf", ["YMA01", 2012, "Jan", "examiner_report", "6677", null]],
    // for the whole session: no paper, so nothing to mark
    ["IGCSE/Physics (4PH0)/2015 June/Examiner Report.pdf", ["4PH1", 2015, "May/Jun", "examiner_report", null, null]],
  ])("%s", (path, want) => {
    expect(at(path)).toEqual(want);
  });
});

describe("what must stay unread", () => {
  it.each([
    ["no qualification", "Pure Mathematics 1 January 2024 MS.pdf"],
    ["no board, and both have IGCSE Physics", "IGCSE/Physics/2023/June/Paper 1P QP.pdf"],
    ["Mathematics A or B", "Edexcel IGCSE/Maths/2023/June/Paper 1H QP.pdf"],
    ["English Language A, B or Literature", "Edexcel IGCSE/English/2023/June/Paper 1.pdf"],
    ["two subjects", "Edexcel IGCSE/Economics & Business/2023/June/Paper 1.pdf"],
    ["the UK A Level or the international one", "Edexcel A Level/Physics/2023/June/Unit 1.pdf"],
    ["no such board and level here", "Edexcel O Level/Physics/2023/June/Paper 1P.pdf"],
    ["both levels in one folder name", "IGCSE and IAL/Physics/2023/June/Unit 1.pdf"],
    ["a subject we don't have", "Edexcel IGCSE/Geography/2023/June/Paper 1.pdf"],
    ["Bangladesh Studies is not Bangla", "Edexcel IGCSE/Bangladesh Studies/2023/June/Paper 1.pdf"],
    ["nor is its Bangla version", "Edexcel IGCSE/Bangladesh Studies (Bangla)/2023/June/Paper 1.pdf"],
    ["the code of Bangladesh Studies in a Bangla folder", "Edexcel IGCSE/Bangla/4BN1_01_que_20230519.pdf"],
    ["a code we don't have, next to a subject we do have", "Edexcel IGCSE/Physics/4SS0_1P_que_20210519.pdf"],
    ["a Cambridge code we don't have", "Cambridge IGCSE/Physics/0972_s23_qp_42.pdf"],
    ["a subject and another one we can't place", "Edexcel IGCSE/Maths and Physics/2023/June/Paper 1.pdf"],
    ["another subject with maths in its name", "CAIE/A Level/Further Mathematics/2023/Oct Nov/Paper 12.pdf"],
    ["Cambridge 9-1 has codes of its own", "Cambridge IGCSE/Physics (9-1)/2023/May June/Paper 42 QP.pdf"],
    ["years when another specification had this name", "IAL/Physics/2019/June/Unit 1 QP.pdf"],
    ["9608 or 9618", "Cambridge International AS & A Level/Computer Science/2021/Nov/Paper 12.pdf"],
    ["a photo whose number is a UK maths unit", "IAL/Maths/2023/June/IMG_6666.pdf"],
    ["a modular unit code", "Edexcel/IGCSE/Mathematics A/Modular/2025/June/4WM1H_01_que_20250515.pdf"],
    ["a modular folder", "Edexcel/IGCSE/Mathematics A/Modular/2025/June/Paper 1H QP.pdf"],
    ["a modular folder under the linear code", "Edexcel/IGCSE/Mathematics A (4MA1)/Modular/2025/June/Unit 1 QP.pdf"],
    ["a modular award code", "Edexcel/IGCSE/Mathematics A (4XMAF)/2025/June/Unit 1F QP.pdf"],
    ["units at International GCSE are modular", "Edexcel/IGCSE/Mathematics A/2025/June/Unit 1H QP.pdf"],
    ["double award science", "Edexcel IGCSE/Science Double Award/Physics/2023/June/1P.pdf"],
    ["a phone picture", "IMG_2045.pdf"],
  ])("the subject: %s", (_, path) => {
    expect(at(path)[0]).toBeNull();
  });

  it("keeps the linear paper that lies in a modular folder", () => {
    expect(at("IGCSE/Mathematics A/Modular/4MA1_1H_que_20240516.pdf")[0]).toBe("4MA1");
  });

  it("the year and the session, when a name has more than one", () => {
    expect(at("4PH1/2019 - 2024/June/Paper 1P.pdf").slice(1, 3)).toEqual([null, "May/Jun"]);
    expect(at("4PH1/2023-24/January/Paper 1P.pdf").slice(1, 3)).toEqual([null, "Jan"]);
    expect(at("4PH1/2023/Jan & June/Paper 1P.pdf").slice(1, 3)).toEqual([2023, null]);
    expect(at("4PH1/2022/June19 Paper 1P.pdf").slice(1, 3)).toEqual([null, "May/Jun"]); // a day or another year
    expect(at("4MA1/2023 Winter/Paper 1H.pdf").slice(1, 3)).toEqual([2023, null]); // January or November
  });

  it("the paper, when it isn't clear which", () => {
    expect(at("4MA1/June 2023/Paper 1H and 2H.pdf")[4]).toBeNull();
    expect(at("4PM1/2023/June/Papers 1-2.pdf")[4]).toBeNull();
    expect(at("IAL/Physics/2023/Oct/Paper 1.pdf")[4]).toBeNull(); // which of the six units?
    expect(at("IAL/Mathematics/2023 Jan/P1 & P2 QP.pdf")[4]).toBeNull();
    expect(at("Markscheme-Unit2(WSP01)-January2023.pdf")[4]).toBeNull(); // says two different things
    expect(at("4EA1 1 May 2024.pdf")[4]).toBeNull(); // a day
  });

  it("a question paper and its mark scheme in one file, and papers nobody sat", () => {
    expect(at("4PH1/2023/June/Paper 1P QP+MS.pdf")[3]).toBe("other");
    expect(at("4PH1 June 2023 Specimen Paper 1P.pdf")[3]).toBe("other");
  });
});
