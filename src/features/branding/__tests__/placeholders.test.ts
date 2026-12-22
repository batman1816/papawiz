import { describe, expect, it } from "vitest";
import { fillPlaceholders, formatPrintDate } from "../placeholders";

const ctx = { title: "Algebra 1", subject: "Mathematics", code: "0580", date: "22 Dec 2026", page: 2, pages: 5, institution: "DGS" };

describe("fillPlaceholders", () => {
  it("fills every placeholder", () => {
    expect(fillPlaceholders("{title} | {subject} {code} | {date} | Page {page} of {pages} | {institution}", ctx)).toBe(
      "Algebra 1 | Mathematics 0580 | 22 Dec 2026 | Page 2 of 5 | DGS",
    );
  });
  it("ignores case and inner spaces, leaves unknown names alone", () => {
    expect(fillPlaceholders("{ TITLE } {nope} {Page}", ctx)).toBe("Algebra 1 {nope} 2");
  });
  it("empty values vanish and spaces are tidied", () => {
    expect(fillPlaceholders("{code} {subject}", { subject: "Maths" })).toBe("Maths");
    expect(fillPlaceholders("  a   {title}  ", { title: null })).toBe("a");
    expect(fillPlaceholders("", ctx)).toBe("");
  });
  it("does not re-expand values and handles repeated names", () => {
    expect(fillPlaceholders("{title}{title}", { title: "{page}" })).toBe("{page}{page}");
    expect(fillPlaceholders("page {page}/{pages}", { page: 0, pages: 0 })).toBe("page 0/0");
  });
  it("formats the date in Bangladesh time", () => {
    expect(formatPrintDate(new Date("2026-12-22T19:00:00Z"))).toBe("23 Dec 2026");
  });
});
