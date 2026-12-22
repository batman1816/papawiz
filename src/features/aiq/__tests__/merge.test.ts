import { describe, expect, it } from "vitest";
import { mergeAiItems, slotKey, toSaveItems, type PaperSlot } from "../merge";

const past = (id: string, over: Partial<PaperSlot> = {}): PaperSlot => ({ questionId: id, aiQuestionId: null, locked: false, marksOverride: null, ...over });
const ai = (id: string, over: Partial<PaperSlot> = {}): PaperSlot => ({ questionId: null, aiQuestionId: id, locked: false, marksOverride: null, ...over });
const keys = (s: PaperSlot[]) => s.map(slotKey);

describe("mergeAiItems", () => {
  it("puts AI items back where they were", () => {
    const before = [past("a"), ai("X"), past("b"), ai("Y")];
    const out = mergeAiItems(before, [past("c"), past("d")]);
    expect(keys(out)).toEqual(["q:c", "ai:X", "q:d", "ai:Y"]);
  });
  it("keeps the AI item itself: lock and marks included", () => {
    const x = ai("X", { locked: true, marksOverride: 6 });
    const out = mergeAiItems([x, past("a")], [past("b")]);
    expect(out[0]).toBe(x);
  });
  it("with fewer past items the AI items move up", () => {
    const out = mergeAiItems([past("a"), past("b"), past("c"), ai("X")], [past("n")]);
    expect(keys(out)).toEqual(["q:n", "ai:X"]);
  });
  it("with more past items they fill the other places", () => {
    const out = mergeAiItems([ai("X"), past("a")], [past("n"), past("m"), past("o")]);
    expect(keys(out)).toEqual(["ai:X", "q:n", "q:m", "q:o"]);
  });
  it("two AI items next to each other stay together", () => {
    const out = mergeAiItems([ai("X"), ai("Y"), past("a")], [past("n")]);
    expect(keys(out)).toEqual(["ai:X", "ai:Y", "q:n"]);
  });
  it("no AI items: the new list as it is", () => {
    expect(keys(mergeAiItems([past("a")], [past("n"), past("m")]))).toEqual(["q:n", "q:m"]);
  });
  it("only AI items: unchanged", () => {
    expect(keys(mergeAiItems([ai("X"), ai("Y")], []))).toEqual(["ai:X", "ai:Y"]);
  });
  it("never loses or doubles an item", () => {
    for (let n = 0; n < 6; n++) {
      for (let m = 0; m < 6; m++) {
        const before = Array.from({ length: n + m }, (_, i) => (i % 2 === 0 && i / 2 < n ? ai(`A${i}`) : past(`P${i}`)));
        const aiCount = before.filter((s) => s.aiQuestionId).length;
        const now = Array.from({ length: m }, (_, i) => past(`N${i}`));
        const out = mergeAiItems(before, now);
        expect(out).toHaveLength(aiCount + m);
        expect(new Set(keys(out)).size).toBe(out.length);
        expect(out.filter((s) => s.aiQuestionId)).toHaveLength(aiCount);
      }
    }
  });
});

describe("toSaveItems", () => {
  it("passes AI items through with their id, lock and marks", () => {
    expect(toSaveItems([past("a", { locked: true, marksOverride: 3 }), ai("X", { marksOverride: 5 })])).toEqual([
      { question_id: "a", locked: true, marks_override: 3 },
      { ai_question_id: "X", locked: false, marks_override: 5 },
    ]);
  });
});
