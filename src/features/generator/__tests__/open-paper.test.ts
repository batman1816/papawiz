import { describe, expect, it } from "vitest";
import { findOpenPaper, generateHref, groupPapers, openPaperHref, type PaperRow } from "../open-paper";

const src = [
  { year: 2024, sessionId: "a", series: "May/Jun", paper_number: "4", variant: "2" },
  { year: 2024, sessionId: "b", series: "Jan", paper_number: "WMA11", variant: null },
];
const back = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams) as Record<string, string>;

describe("open one past paper", () => {
  it("a link finds its own paper again", () => {
    for (const s of src) {
      const href = openPaperHref("syl", { year: s.year, series: s.series, paper: s.paper_number, variant: s.variant });
      expect(findOpenPaper(src, back(href))).toBe(s);
    }
  });
  it("ignores papers that do not exist and plain builder links", () => {
    expect(findOpenPaper(src, { year: "2024", session: "May/Jun", paper: "4", variant: "9" })).toBeNull();
    expect(findOpenPaper(src, {})).toBeNull();
  });
  it("keeps the whole link, so sign-in comes back to exactly the same place", () => {
    const href = openPaperHref("syl", { year: 2024, series: "May/Jun", paper: "4", variant: "2" });
    const params = Object.fromEntries(new URL(href, "http://x").searchParams);
    expect(generateHref(params)).toBe(href);
    expect(generateHref({ syllabus: "s", kind: "worksheet", other: ["a", "b"], none: undefined })).toBe("/generate?syllabus=s&kind=worksheet&other=a&other=b");
    expect(generateHref({})).toBe("/generate");
  });
  it("groups newest first with papers in number order", () => {
    const row = (year: number, series: string, paper_number: string, variant: string): PaperRow => ({ id: `${year}${paper_number}${variant}`, year, series, paper_number, variant, questions: 1, marks: 1 });
    const g = groupPapers([row(2022, "May/Jun", "10", "1"), row(2022, "May/Jun", "2", "2"), row(2024, "Oct/Nov", "1", "1")]);
    expect(g.map((y) => y.year)).toEqual([2024, 2022]);
    expect(g[1]!.sessions[0]!.papers.map((p) => p.paper_number)).toEqual(["2", "10"]);
  });
});
