import { describe, expect, it } from "vitest";
import { EngineRequestError, GenerateRequestSchema, parseRequest } from "../schema";
import { baseRequest } from "./helpers";

describe("request schema", () => {
  it("accepts a valid request and fills defaults", () => {
    const r = parseRequest({
      syllabusVersionId: "sv",
      title: "T",
      durationMinutes: 60,
      targetMarks: 50,
      difficultyMix: "any",
    });
    expect(r.allowOverBy).toBe(0);
    expect(r.ordering).toBe("progressive");
    expect(r.topics).toEqual({ include: [], exclude: [] });
    expect(r.lockedItems).toEqual([]);
    expect(r.excludePreviouslyUsed).toBe(false);
  });

  it("requires difficulty percentages to sum to 100", () => {
    expect(GenerateRequestSchema.safeParse(baseRequest({ difficultyMix: { easy: 30, medium: 40, hard: 20 } })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ difficultyMix: { easy: 33.3, medium: 33.3, hard: 33.4 } })).success).toBe(true);
  });

  it("requires type percentages to sum to 100 and be among chosen types", () => {
    expect(GenerateRequestSchema.safeParse(baseRequest({ typeMix: { a: 50, b: 40 } })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ typeMix: { a: 50, b: 50 } })).success).toBe(true);
    expect(GenerateRequestSchema.safeParse(baseRequest({ questionTypes: ["a"], typeMix: { a: 50, b: 50 } })).success).toBe(false);
  });

  it("rejects non-positive or fractional targetMarks", () => {
    expect(GenerateRequestSchema.safeParse(baseRequest({ targetMarks: 0 })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ targetMarks: 10.5 })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ targetMarks: -3 })).success).toBe(false);
  });

  it("rejects include/exclude overlap, min > max and bad weights", () => {
    expect(GenerateRequestSchema.safeParse(baseRequest({ topics: { include: ["a"], exclude: ["a"] } })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ questionCount: { min: 5, max: 3 } })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ marksPerQuestion: { min: 5, max: 3 } })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ topicWeights: { a: 0 } })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ topics: { include: ["a"], exclude: [] }, topicWeights: { b: 1 } })).success).toBe(false);
    expect(GenerateRequestSchema.safeParse(baseRequest({ seed: -1 })).success).toBe(false);
  });

  it("parseRequest throws EngineRequestError with issues", () => {
    try {
      parseRequest({ title: "" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EngineRequestError);
      expect((e as EngineRequestError).issues.length).toBeGreaterThan(0);
    }
  });
});
