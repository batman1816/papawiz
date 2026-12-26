import { describe, expect, it } from "vitest";
import { crumbsFor, levelName, viewerPaper, type FileRow, type PaperView } from "../paper";

const physics = { code: "0625", subject: "Physics", qual: "Cambridge IGCSE" };
const qp: FileRow = { id: "qp", file_name: "0625_s23_qp_42.pdf", kind: "question_paper", syllabus_id: "s", year: 2023, series: "May/Jun", paper_number: "4", variant: "2" };
const ms: FileRow = { ...qp, id: "ms", file_name: "0625_s23_ms_42.pdf", kind: "mark_scheme" };
const view = (o: Partial<PaperView> = {}): PaperView => ({ file: qp, question_paper: qp, mark_scheme: ms, paper_key: "0625|2023|May/Jun|4|2", code: "0625", subject: "Physics", level: "Cambridge IGCSE", duration_minutes: 75, total_marks: 80, boundaries: [], me: null, ...o });

describe("the viewer's paper", () => {
  it("puts the mark scheme beside the paper, whichever of the two was opened", () => {
    const pair = { name: "paper 42", session: "May / June", doc: { id: "qp", src: "/past-papers/file/qp/pdf", label: "question paper" }, scheme: { id: "ms", src: "/past-papers/file/ms/pdf", label: "mark scheme" } };
    expect(viewerPaper(view())).toMatchObject({ ...pair, startOnScheme: false });
    expect(viewerPaper(view({ file: ms }))).toMatchObject({ ...pair, startOnScheme: true });
  });

  it("shows a file alone when its other half is missing", () => {
    expect(viewerPaper(view({ mark_scheme: null }))).toMatchObject({ doc: { id: "qp" }, scheme: null, startOnScheme: false });
    expect(viewerPaper(view({ file: ms, question_paper: null }))).toMatchObject({ doc: { id: "ms", kind: "mark_scheme" }, scheme: null, startOnScheme: false });
  });

  it("opens a booklet with the mark scheme of its paper", () => {
    expect(viewerPaper(view({ file: { ...qp, id: "in", kind: "insert" } }))).toMatchObject({ doc: { id: "in" }, scheme: { id: "ms" }, startOnScheme: false });
  });

  it("works for a file nobody has filled in yet", () => {
    const file: FileRow = { ...qp, kind: "other", syllabus_id: null, year: null, series: null, paper_number: null, variant: null };
    expect(viewerPaper(view({ file, question_paper: null, mark_scheme: null, paper_key: null, code: null, subject: null, level: null }))).toMatchObject({ name: "past paper", key: null, scheme: null, crumbs: [{ text: "past papers" }] });
  });

  it("tells a visitor from a student who saved nothing", () => {
    expect(viewerPaper(view()).me).toBeNull();
    expect(viewerPaper(view({ me: { done_at: null, bookmarked_at: null, mock: null } })).me).toEqual({ done: false, saved: false });
    expect(viewerPaper(view({ me: { done_at: "2026-12-26T04:00:00Z", bookmarked_at: null, mock: null } })).me).toEqual({ done: true, saved: false });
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
