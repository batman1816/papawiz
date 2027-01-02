import { describe, expect, it, vi } from "vitest";

const TOTAL = 1254; // the biggest syllabus has more questions than one answer of the database holds
const rows = Array.from({ length: TOTAL }, (_, i) => ({ question_id: `q${String(i).padStart(4, "0")}`, year: 2020 + (i % 5), paper_number: i % 2 ? "1H" : "2H", topics: [] }));
const used = rows.filter((_, i) => i % 7 === 0).map((r) => ({ question_id: r.question_id }));
const calls: string[] = [];
const kept = new Map<string, unknown>();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...a: unknown[]) => Promise<unknown>, key: string[]) => async (...a: unknown[]) => {
    const k = JSON.stringify([key, a]);
    if (!kept.has(k)) kept.set(k, await fn(...a));
    return kept.get(k);
  },
}));
vi.mock("@/lib/public-data", () => ({ readPublic: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string) => {
      calls.push(name);
      return { data: rows, error: null };
    },
    from: (table: string) => {
      const q = { select: () => q, order: () => q, range: async (a: number, b: number) => (calls.push(table), { data: used.slice(a, b + 1), error: null }) };
      return q;
    },
  }),
}));

const { loadPoolRows } = await import("../data");

describe("the pool of a big syllabus", () => {
  it("has every question, marks the ones this student had, and is read once for everybody", async () => {
    const all = await loadPoolRows("v1");
    expect(all).toHaveLength(TOTAL);
    expect(all.filter((r) => r.recently_used)).toHaveLength(used.length);
    await loadPoolRows("v1", [2024], ["1H"]);
    expect(calls.filter((c) => c === "engine_pool_json")).toHaveLength(1);
  });

  it("keeps to the years and papers asked for", async () => {
    const some = await loadPoolRows("v1", [2024], ["1H"]);
    expect(some.length).toBeGreaterThan(100);
    expect(some.every((r) => r.year === 2024 && r.paper_number === "1H")).toBe(true);
    expect(await loadPoolRows("v1", [], [])).toHaveLength(TOTAL); // nothing chosen means everything
  });
});
