import { describe, expect, it } from "vitest";
import { crumbsFor, levelName, partner, viewerPaper, type FileRow } from "../paper";

const physics = { code: "0625", subject: "Physics", qual: "Cambridge IGCSE" };
const row = (o: Partial<FileRow> = {}): FileRow => ({ id: "qp", file_name: "0625_s23_qp_42.pdf", kind: "question_paper", syllabus_id: "s", year: 2023, series: "May/Jun", paper_number: "4", variant: "2", ...o });
const file = (id: string, o: Partial<FileRow> = {}) => {
  const r = row({ id, ...o });
  return { id, kind: r.kind, year: r.year!, series: r.series!, paper_number: r.paper_number, variant: r.variant };
};

describe("the viewer's paper", () => {
  it("finds the mark scheme of exactly this paper", () => {
    const files = [
      file("other variant", { kind: "mark_scheme", variant: "1" }),
      file("other session", { kind: "mark_scheme", series: "Oct/Nov" }),
      file("other year", { kind: "mark_scheme", year: 2022 }),
      file("ms", { kind: "mark_scheme" }),
    ];
    expect(partner(files, row(), "mark_scheme")).toBe("ms");
    expect(partner(files.slice(0, 3), row(), "mark_scheme")).toBeNull();
  });

  it("treats a missing variant and an empty one as the same, and never pairs files without a paper number", () => {
    expect(partner([file("ms", { kind: "mark_scheme", variant: null })], row({ variant: "" }), "mark_scheme")).toBe("ms");
    expect(partner([file("ms", { kind: "mark_scheme", paper_number: null })], row({ paper_number: null }), "mark_scheme")).toBeNull();
  });

  it("puts the mark scheme beside the paper, whichever of the two was opened", () => {
    const files = [file("qp"), file("ms", { kind: "mark_scheme" })];
    const pair = { name: "paper 42", doc: { id: "qp", src: "/past-papers/file/qp/pdf", label: "question paper" }, scheme: { id: "ms", src: "/past-papers/file/ms/pdf", label: "mark scheme" } };
    expect(viewerPaper(row(), physics, files, false)).toMatchObject({ ...pair, startOnScheme: false });
    expect(viewerPaper(row({ id: "ms", kind: "mark_scheme" }), physics, files, false)).toMatchObject({ ...pair, startOnScheme: true });
  });

  it("shows a file alone when its other half is missing", () => {
    expect(viewerPaper(row(), physics, [file("qp")], false)).toMatchObject({ doc: { id: "qp" }, scheme: null, startOnScheme: false });
    expect(viewerPaper(row({ id: "ms", kind: "mark_scheme" }), physics, [], false)).toMatchObject({ doc: { id: "ms", kind: "mark_scheme" }, scheme: null, startOnScheme: false });
  });

  it("makes a clickable way back", () => {
    expect(crumbsFor(physics, 2023, "May/Jun")).toEqual([
      { text: "igcse", href: "/past-papers?q=Cambridge%20IGCSE" },
      { text: "physics", href: "/past-papers/0625" },
      { text: "2023", href: "/past-papers/0625?year=2023" },
      { text: "may/june", href: "/past-papers/0625?year=2023#s-2023-May/Jun" },
    ]);
    expect(crumbsFor(null, null, null)).toEqual([{ text: "past papers", href: "/past-papers" }]);
  });

  it("shortens the levels", () => {
    expect(["Cambridge IGCSE", "Pearson Edexcel International GCSE", "Cambridge O Level", "Cambridge International AS & A Level"].map(levelName)).toEqual(["igcse", "igcse", "o level", "a level"]);
  });
});
