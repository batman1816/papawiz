import { describe, expect, it } from "vitest";
import { bulkReviewSchema } from "@/features/admin/schemas";
import { reportErrorText } from "../errors";
import { parseQueue } from "../queue";
import { reasonLabel, REASONS } from "../reasons";
import {
  describeFilter,
  needsTypedNumber,
  parseFacets,
  parseReviewList,
  parseReviewQuery,
  reasonWords,
  reviewHref,
  sortedFirst,
  typedNumberMatches,
} from "../review";
import { fixMarksSchema, partsFromForm, reportActionSchema, reportSchema } from "../schemas";

const Q = "010ef8de-c4ce-4cd4-bbc9-49a0c7a3e162";
const AI = "9f2f3a04-3b1a-4c0e-8a0e-1f6c2b8f6a11";

describe("report schema", () => {
  it("takes reasons and a trimmed note for a past-paper question", () => {
    const r = reportSchema.safeParse({ questionId: Q, aiQuestionId: null, reasons: ["wrong_marks", "wrong_marks", "other"], note: "  3 marks, not 4 ", share: true });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.reasons).toEqual(["wrong_marks", "other"]);
      expect(r.data.note).toBe("3 marks, not 4");
      expect(r.data.share).toBe(false); // sharing is only for AI-made questions
    }
  });
  it("lets an AI question be shared", () => {
    const r = reportSchema.safeParse({ questionId: null, aiQuestionId: AI, reasons: ["ai_answer_wrong"], share: true });
    expect(r.success && r.data.share).toBe(true);
  });
  it("needs a reason, a known reason, one question and a short note", () => {
    const base = { questionId: Q, aiQuestionId: null, reasons: ["other"], note: "" };
    expect(reportSchema.safeParse({ ...base, reasons: [] }).success).toBe(false);
    expect(reportSchema.safeParse({ ...base, reasons: ["spam"] }).success).toBe(false);
    expect(reportSchema.safeParse({ ...base, questionId: null }).success).toBe(false);
    expect(reportSchema.safeParse({ ...base, aiQuestionId: AI }).success).toBe(false);
    expect(reportSchema.safeParse({ ...base, questionId: "nope" }).success).toBe(false);
    expect(reportSchema.safeParse({ ...base, note: "x".repeat(500) }).success).toBe(true);
    expect(reportSchema.safeParse({ ...base, note: "x".repeat(501) }).success).toBe(false);
  });
  it("offers the seven reasons from the brief, all with labels", () => {
    expect(REASONS.map((r) => r.key)).toEqual(["wrong_marks", "picture_cut_off", "wrong_mark_scheme", "wrong_topic", "text_unreadable", "ai_answer_wrong", "other"]);
    expect(reasonLabel("picture_cut_off")).toBe("picture cut off");
    expect(reasonLabel("made_up_thing")).toBe("made up thing");
  });
});

describe("staff report actions", () => {
  it("wants exactly one target", () => {
    expect(reportActionSchema.safeParse({ question_id: Q, action: "dismiss" }).success).toBe(true);
    expect(reportActionSchema.safeParse({ report_id: AI, action: "resolved" }).success).toBe(true);
    expect(reportActionSchema.safeParse({ action: "resolved" }).success).toBe(false);
    expect(reportActionSchema.safeParse({ question_id: Q, report_id: AI, action: "resolved" }).success).toBe(false);
    expect(reportActionSchema.safeParse({ question_id: Q, action: "delete" }).success).toBe(false);
  });
  it("reads part marks from the form and rejects silly ones", () => {
    const f = new FormData();
    f.set("question_id", Q);
    f.set(`part:${AI}`, "4");
    f.set("part:empty", "");
    f.set("other", "9");
    expect(partsFromForm(f)).toEqual([{ id: AI, marks: 4 }]);
    expect(fixMarksSchema.safeParse({ question_id: Q, parts: [{ id: AI, marks: 4 }] }).success).toBe(true);
    expect(fixMarksSchema.safeParse({ question_id: Q, parts: [{ id: AI, marks: -1 }] }).success).toBe(false);
    expect(fixMarksSchema.safeParse({ question_id: Q, parts: [{ id: AI, marks: 2.5 }] }).success).toBe(false);
    expect(fixMarksSchema.safeParse({ question_id: Q, parts: [{ id: AI, marks: Number.NaN }] }).success).toBe(false);
    expect(fixMarksSchema.safeParse({ question_id: Q, parts: [] }).success).toBe(false);
  });
});

describe("friendly errors", () => {
  it("maps the codes the database uses", () => {
    expect(reportErrorText({ code: "23505", message: "you already reported this question" })).toMatch(/already reported/);
    expect(reportErrorText({ code: "53400", message: "you can send 40 reports a day" })).toMatch(/40 reports/);
    expect(reportErrorText({ code: "P0002", message: "question not found" })).toMatch(/can't find/);
    expect(reportErrorText({ code: "RVCNT", message: "the list changed: it now has 12 questions" })).toMatch(/it now has 12 questions/);
    expect(reportErrorText({ code: "42501", message: "sign in first" })).toMatch(/sign in again/);
    expect(reportErrorText({ code: "42501", message: "staff only" })).toMatch(/team only/);
    expect(reportErrorText({ code: "22023", message: "marks must be whole numbers from 0 to 100" })).toBe("marks must be whole numbers from 0 to 100.");
    expect(reportErrorText({ code: "22023", message: "some internal text" })).not.toMatch(/internal/);
    expect(reportErrorText({ code: "XX000", message: "relation foo does not exist" }, "try again.")).toBe("try again.");
  });
});

describe("review filters", () => {
  it("keeps good values and drops hand-edited rubbish", () => {
    const q = parseReviewQuery({ board: Q, subject: "not-a-guid", paper: [AI, "x"], reason: "missing_marks", page: "3" });
    expect(q).toEqual({ board: Q, subject: undefined, paper: AI, reason: "missing_marks", page: 3 });
    expect(parseReviewQuery({ reason: "a b; drop table", page: "-4" })).toEqual({ board: undefined, subject: undefined, paper: undefined, reason: undefined, page: 1 });
    expect(parseReviewQuery({ page: "99999" }).page).toBe(1000);
    expect(parseReviewQuery({}).page).toBe(1);
  });
  it("writes addresses without empty parts", () => {
    expect(reviewHref({})).toBe("/admin/review");
    expect(reviewHref({ page: 1 })).toBe("/admin/review");
    expect(reviewHref({ board: Q, reason: "none", page: 2 })).toBe(`/admin/review?board=${Q}&reason=none&page=2`);
  });
  it("describes a filter in words", () => {
    expect(describeFilter({}, {})).toBe("everything waiting");
    expect(describeFilter({ reason: "missing_marks" }, { subject: "Mathematics" })).toBe("Mathematics · missing marks");
  });
});

describe("the sorting's flags", () => {
  it("reads in plain words and leads the list, doubtful first", () => {
    expect(reasonWords("sorted_clean")).toBe("looks clean");
    const list = ["paper_total_differs", "sorted_clean", "none", "sorted_look", "sorted_broken"].map((reason) => ({ reason }));
    expect(sortedFirst(list).map((r) => r.reason)).toEqual(["sorted_broken", "sorted_look", "sorted_clean", "paper_total_differs", "none"]);
  });
});

describe("typing the number", () => {
  it("asks only past 100", () => {
    expect(needsTypedNumber(100)).toBe(false);
    expect(needsTypedNumber(101)).toBe(true);
    expect(needsTypedNumber(2240)).toBe(true);
  });
  it("accepts the exact number, with commas or spaces, and nothing else", () => {
    expect(typedNumberMatches("2240", 2240)).toBe(true);
    expect(typedNumberMatches("2,240", 2240)).toBe(true);
    expect(typedNumberMatches(" 2 240 ", 2240)).toBe(true);
    expect(typedNumberMatches("2241", 2240)).toBe(false);
    expect(typedNumberMatches("", 2240)).toBe(false);
    expect(typedNumberMatches("yes", 2240)).toBe(false);
    expect(typedNumberMatches("2240x", 2240)).toBe(false);
  });
  it("the bulk schema enforces it on the server too", () => {
    const base = { action: "approve", expected: "2240" };
    expect(bulkReviewSchema.safeParse(base).success).toBe(false);
    expect(bulkReviewSchema.safeParse({ ...base, typed: "2000" }).success).toBe(false);
    expect(bulkReviewSchema.safeParse({ ...base, typed: "2240" }).success).toBe(true);
    expect(bulkReviewSchema.safeParse({ action: "reject", expected: "100" }).success).toBe(true);
    expect(bulkReviewSchema.safeParse({ action: "approve", expected: "5001", typed: "5001" }).success).toBe(false);
    expect(bulkReviewSchema.safeParse({ action: "approve", expected: "5", reason: "no good!" }).success).toBe(false);
  });
});

describe("reading what the database returns", () => {
  it("reads the reports queue and skips what isn't a row", () => {
    const q = parseQueue({
      questions: [
        { question_id: Q, number: "3", marks: 4, status: "approved", people: 2, reports: 3, last_at: "2026-12-22T10:00:00Z", reasons: { wrong_marks: 2 }, notes: ["hi", 5], paper: "0580 May/June 2023 paper 4/2", subject: "Maths", board: "CAIE", assets: [{ kind: "page_crop", path: "qa/x.pdf", mime: "application/pdf" }], parts: [{ id: AI, label: "3(a)", marks: 4 }] },
        "junk",
      ],
      ai: [{ id: AI, reasons: ["ai_answer_wrong"], note: null, shared_text: null, at: "2026-12-22T10:00:00Z" }],
      total_questions: 1,
      total_ai: 1,
    });
    expect(q.questions).toHaveLength(1);
    expect(q.questions[0]!.notes).toEqual(["hi"]);
    expect(q.questions[0]!.people).toBe(2);
    expect(q.ai[0]!.shared_text).toBeNull();
    expect(parseQueue(null)).toEqual({ questions: [], ai: [], total_questions: 0, total_ai: 0 });
  });
  it("reads facets and a review page", () => {
    const f = parseFacets({ total: 3829, approvable: 3000, boards: [{ id: Q, name: "CAIE", n: 3829 }], subjects: [], papers: [{ id: AI, label: "p4", n: 12 }], reasons: [{ reason: "none", n: 4 }] });
    expect(f.total).toBe(3829);
    expect(f.papers[0]!.n).toBe(12);
    expect(parseFacets(undefined).boards).toEqual([]);
    const l = parseReviewList({ total: 1, items: [{ id: Q, number: "2", marks: 3, licence: "permitted", confidence: 0.8, approvable: true, reasons: [{ reason: "missing_marks", confidence: null, details: { a: 1 } }], assets: [], parts: [{ id: AI, label: "2", marks: 3 }], reporters: 0 }] });
    expect(l.items[0]!.approvable).toBe(true);
    expect(l.items[0]!.parts[0]!.marks).toBe(3);
  });
});
