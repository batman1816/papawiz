import { describe, expect, it } from "vitest";
import type { CatalogBoard } from "@/lib/public-data";
import { DEMO_TOPICS, LEVELS, pickDemoPaper, type DemoQ, type Level } from "../demoBank";
import { homeFaq } from "../faq";
import { homeJsonLd } from "../structured-data";
import { catalogFacts, shortTitle, subjectLevels } from "../subjects";

const syllabus = (code: string, title: string, questions: number, years: number[] | null = [2021, 2025]) => ({
  id: code, code, title, subject: { id: code, slug: code, name: title }, version_id: code, version_label: "", questions, years: years as number[],
});
const catalog: CatalogBoard[] = [
  { id: "e", slug: "edexcel", name: "Pearson Edexcel", short_name: "Edexcel", qualifications: [
    { id: "ig", slug: "international-gcse", name: "Pearson Edexcel International GCSE", level: null, syllabuses: [syllabus("4PH1", "Physics", 3, [2020, 2024]), syllabus("4BA0", "Bangla", 0, null)] },
  ] },
  { id: "c", slug: "cambridge", name: "Cambridge International", short_name: "Cambridge", qualifications: [
    { id: "g", slug: "igcse", name: "Cambridge IGCSE", level: null, syllabuses: [syllabus("0625", "Physics", 5)] },
    { id: "o", slug: "o-level", name: "Cambridge O Level", level: null, syllabuses: [syllabus("9999", "Empty", 0, null)] },
  ] },
];

describe("subjects on the home page", () => {
  it("groups boards by level and leaves out empty subjects and levels", () => {
    const levels = subjectLevels(catalog);
    expect(levels.map((l) => l.key)).toEqual(["igcse"]);
    expect(levels[0]!.lists.map((l) => [l.board, l.name, l.rows.map((r) => r.code)])).toEqual([
      ["Cambridge", "IGCSE", ["0625"]],
      ["Edexcel", "International GCSE", ["4PH1"]],
    ]);
  });
  it("counts only subjects with questions, and knows when there is no catalogue", () => {
    expect(catalogFacts(catalog)).toEqual({ subjects: 2, from: 2020, to: 2025, years: [2020, 2021, 2024, 2025] });
    expect(catalogFacts([])).toBeNull();
    expect(subjectLevels([])).toEqual([]);
  });
  it("shortens long titles", () => {
    expect(shortTitle("Mathematics (Syllabus D)")).toBe("Mathematics");
    expect(shortTitle("Information and Communication Technology")).toBe("ICT");
  });
});

describe("the demo", () => {
  it("never goes over the total and never repeats a question", () => {
    for (const subject of Object.keys(DEMO_TOPICS) as DemoQ["subject"][])
      for (const level of Object.keys(LEVELS) as Level[])
        for (const marks of [10, 15, 20, 25, 30])
          for (let seed = 1; seed <= 20; seed++) {
            const p = pickDemoPaper({ subject, topics: DEMO_TOPICS[subject], marks, level, seed });
            expect(p.total).toBeLessThanOrEqual(marks);
            expect(p.total).toBe(p.questions.reduce((s, q) => s + q.marks, 0));
            expect(new Set(p.questions.map((q) => q.id)).size).toBe(p.questions.length);
          }
  });
});

describe("structured data", () => {
  it("says the same as the page and cannot close the script tag", () => {
    const faq = homeFaq({ prices: { currency: "BDT", premium: { monthly: 599, yearly: 5990 } }, facts: null });
    const json = homeJsonLd([...faq, { q: "</script>", a: "x" }]);
    expect(json).not.toContain("<");
    const page = JSON.parse(json)["@graph"].find((g: { "@type": string }) => g["@type"] === "FAQPage");
    expect(page.mainEntity.slice(0, -1).map((m: { acceptedAnswer: { text: string } }) => m.acceptedAnswer.text)).toEqual(faq.map((f) => f.a));
  });
});
