import { describe, expect, it } from "vitest";
import { BuilderInputSchema, LENGTHS, MIX_PRESETS } from "../request";
import { fieldFromServer, isInMoreOptions, methodOf, mixOf, setupErrors, type SetupValues } from "../setup";
import { searchSubjects, subjectGroups, type PickerBoard } from "../subjects";

const ok: SetupValues = { kind: "exam", sizing: "marks", title: "t", marks: 40, count: 10, duration: 50, mixMode: "balanced", custom: { easy: 30, medium: 40, hard: 30 }, seed: "" };

describe("builder form rules", () => {
  it("keeps the three engine methods behind the simpler choices", () => {
    expect(methodOf("marks", "balanced")).toBe("marks");
    expect(methodOf("marks", "any")).toBe("marks");
    expect(methodOf("marks", "custom")).toBe("mix");
    expect(methodOf("questions", "custom")).toBe("quick");
  });
  it("keeps the preset ids saved papers use, and always says what each one does", () => {
    expect(MIX_PRESETS.map((p) => [p.id, `${p.label} ${p.emoji}`, p.sub])).toEqual([
      ["chill", "chill 😌", "half the marks are easy"],
      ["balanced", "balanced ⚖️", "some of everything"],
      ["sweaty", "sweaty 🥵", "half the marks are hard"],
    ]);
    expect(LENGTHS.map((l) => l.marks)).toEqual([20, 40, 60, 80]);
    expect(mixOf("marks", "sweaty", ok.custom)).toEqual({ easy: 15, medium: 35, hard: 50 });
    expect(mixOf("questions", "sweaty", ok.custom)).toBe("any");
    expect(mixOf("marks", "any", ok.custom)).toBe("any");
  });
  it("finds every problem, and only the ones that apply", () => {
    expect(setupErrors(ok)).toEqual({});
    expect(Object.keys(setupErrors({ ...ok, title: " ", marks: "", duration: 4, seed: "x" }))).toEqual(["marks", "title", "duration", "seed"]);
    expect(setupErrors({ ...ok, custom: { easy: 1, medium: 1, hard: 1 } })).toEqual({});
    expect(setupErrors({ ...ok, mixMode: "custom", custom: { easy: 50, medium: 50, hard: 50 } }).mix).toContain("150%");
    expect(setupErrors({ ...ok, sizing: "questions", marks: "", count: 61 })).toHaveProperty("count");
    expect(setupErrors({ ...ok, sizing: "questions", marks: "" })).toEqual({});
    expect(setupErrors({ ...ok, kind: "worksheet", duration: "" })).toEqual({});
    expect(setupErrors({ ...ok, kind: "worksheet", duration: 2 })).toHaveProperty("duration");
  });
  it("whatever passes here also passes on the server", () => {
    const base = { syllabusId: "bbbbbbbb-0000-4000-8000-000000000001", title: "t", durationMinutes: 50 };
    for (const [sizing, mode] of [["marks", "balanced"], ["marks", "any"], ["marks", "custom"], ["questions", "sweaty"]] as const) {
      const method = methodOf(sizing, mode);
      const v = { ...base, method, mix: mixOf(sizing, mode, ok.custom), targetMarks: method === "quick" ? null : 40, questionCount: method === "quick" ? 10 : null };
      expect(BuilderInputSchema.safeParse(v).success).toBe(true);
    }
  });
  it("only the marks are outside more options", () => {
    expect(isInMoreOptions("marks")).toBe(false);
    expect((["title", "count", "duration", "mix", "seed"] as const).every(isInMoreOptions)).toBe(true);
    expect(fieldFromServer({ durationMinutes: "x" })).toBe("duration");
    expect(fieldFromServer({ include: "x" })).toBeNull();
  });
});

describe("subject picker", () => {
  const s = (id: string, code: string, subject: string, questions = 5) => ({ id, code, subject, questions });
  const boards: PickerBoard[] = [
    { id: "c", name: "Cambridge International", short: "Cambridge", qualifications: [
      { id: "ol", name: "Cambridge O Level", syllabuses: [s("1", "4024", "Mathematics", 0)] },
      { id: "ig", name: "Cambridge IGCSE", syllabuses: [s("2", "0625", "Physics"), s("3", "0580", "Mathematics"), s("4", "0500", "English", 0)] },
    ] },
    { id: "e", name: "Pearson Edexcel", short: "Edexcel", qualifications: [{ id: "eg", name: "Pearson Edexcel International GCSE", syllabuses: [s("5", "4MA1", "Mathematics A")] }] },
  ];
  const groups = subjectGroups(boards);
  it("groups by board and level, with empty ones last and unready subjects apart", () => {
    expect(groups.map((g) => g.label)).toEqual(["Cambridge IGCSE", "Edexcel IGCSE", "Cambridge O Level"]);
    expect(groups[0]!.ready.map((x) => x.code)).toEqual(["0580", "0625"]);
    expect(groups[0]!.waiting.map((x) => x.code)).toEqual(["0500"]);
  });
  it("searches names, codes and boards together, ready subjects first", () => {
    expect(searchSubjects(groups, "0580").map((x) => x.id)).toEqual(["3"]);
    expect(searchSubjects(groups, "maths").map((x) => x.id)).toEqual(["3", "5", "1"]);
    expect(searchSubjects(groups, "edexcel maths").map((x) => x.id)).toEqual(["5"]);
    expect(searchSubjects(groups, "zzz")).toEqual([]);
    expect(searchSubjects(groups, " ")).toEqual([]);
  });
});
