import { describe, expect, it, vi } from "vitest";

const TOTAL = 1254; // the biggest syllabus has more questions than one answer of the database holds
const rows = Array.from({ length: TOTAL }, (_, i) => ({ question_id: `q${String(i).padStart(4, "0")}`, topics: [] }));
const asked: number[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: () => ({
      order: () => ({
        range: async (from: number, to: number) => {
          asked.push(from);
          return { data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null };
        },
      }),
    }),
  }),
}));

describe("loadPoolRows", () => {
  it("reads every question of a syllabus with more than 1000", async () => {
    const { loadPoolRows, knownTopics } = await import("../data");
    const got = await loadPoolRows("v1");
    expect(got).toHaveLength(TOTAL);
    expect(asked).toEqual([0, 1000]);
    expect(knownTopics.has("q1253")).toBe(true);
  });
});
