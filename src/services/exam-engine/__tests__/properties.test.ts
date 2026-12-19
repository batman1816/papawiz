/**
 * Property-style tests: 240 random pools and requests generated with the engine's own seeded
 * RNG, checking the hard constraints and filters on every result.
 */
import { describe, expect, it } from "vitest";
import { buildDuplicateGroups } from "../pool";
import { parseRequest } from "../schema";
import { Rng } from "../rng";
import { generatePaper, type CandidateUnit, type GenerateRequestInput } from "../index";
import { TYPES, baseRequest, makePool, type Tree } from "./helpers";

function randomRequest(rng: Rng, tree: Tree, pool: CandidateUnit[]): GenerateRequestInput {
  const allSubs = tree.chapters.flatMap((c) => tree.subtopics[c]!);
  const include: string[] = [];
  const roll = rng.int(3);
  if (roll === 1) include.push(...rng.sample(tree.chapters, 1 + rng.int(3)));
  if (roll === 2) include.push(...rng.sample(allSubs, 1 + rng.int(6)));
  const exclude = rng.float() < 0.4 ? rng.sample(allSubs.filter((s) => !include.includes(s)), 1 + rng.int(3)) : [];
  const questionTypes = rng.float() < 0.3 ? rng.sample(TYPES, 2 + rng.int(3)) : [];
  let typeMix: Record<string, number> | undefined;
  if (rng.float() < 0.25) {
    const keys = questionTypes.length > 0 ? questionTypes : rng.sample(TYPES, 2);
    const a = 10 + rng.int(80);
    typeMix = { [keys[0]!]: a, [keys[1]!]: 100 - a };
  }
  const e = rng.int(101);
  const m = rng.int(101 - e);
  const locked = rng.float() < 0.2 ? rng.sample(pool, 1 + rng.int(2)).map((u) => u.id) : [];
  return baseRequest({
    targetMarks: 5 + rng.int(116),
    allowOverBy: rng.float() < 0.15 ? 1 + rng.int(5) : 0,
    difficultyMix: rng.float() < 0.2 ? "any" : { easy: e, medium: m, hard: 100 - e - m },
    topics: { include, exclude },
    questionTypes,
    typeMix,
    questionCount: rng.float() < 0.3 ? { min: rng.int(6), max: 6 + rng.int(20) } : undefined,
    marksPerQuestion: rng.float() < 0.2 ? { min: 1 + rng.int(3), max: 4 + rng.int(9) } : undefined,
    sources: rng.float() < 0.3 ? { years: rng.sample([2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024], 2 + rng.int(6)) } : undefined,
    excludePreviouslyUsed: rng.float() < 0.5,
    allowParts: rng.float() < 0.5,
    ordering: (["progressive", "by_topic", "by_type", "random"] as const)[rng.int(4)],
    seed: rng.nextU32(),
    lockedItems: locked,
  });
}

const within = (path: string, nodePath: string) => path === nodePath || path.startsWith(nodePath + ".");

describe("properties over 240 random pools and requests", () => {
  const master = new Rng(20261219);
  const cases = Array.from({ length: 240 }, (_, k) => {
    const rng = new Rng(master.nextU32());
    const { pool, tree } = makePool(rng, {
      questions: 20 + rng.int(380),
      chapters: 2 + rng.int(5),
      subs: 2 + rng.int(4),
      usedShare: rng.float() * 0.3,
      dupShare: rng.float() * 0.15,
      ineligibleShare: 0.05,
      partShare: 0.4,
    });
    return { k, pool, tree, request: randomRequest(rng, tree, pool) };
  });

  it("every result satisfies the hard constraints and filters", () => {
    let underTarget = 0;
    for (const { pool, tree, request } of cases) {
      const r = generatePaper(pool, request);
      const req = parseRequest(request);
      const byId = new Map(pool.map((u) => [u.id, u]));
      const groups = buildDuplicateGroups(pool);
      const lockedSet = new Set(req.lockedItems);
      const cap = req.targetMarks + req.allowOverBy;
      const lockedMarks = r.items.filter((i) => lockedSet.has(i.unitId)).reduce((a, i) => a + i.marks, 0);

      // totals
      const sum = r.items.reduce((a, i) => a + i.marks, 0);
      expect(r.totals.totalMarks).toBe(sum);
      expect(r.totals.questionCount).toBe(r.items.length);
      if (lockedMarks <= cap) expect(sum).toBeLessThanOrEqual(cap);
      if (sum < req.targetMarks) {
        underTarget++;
        expect(r.shortfall.some((s) => s.code === "TOTAL_UNDER_TARGET")).toBe(true);
      }
      expect(r.items.map((i) => i.number)).toEqual(r.items.map((_, i) => i + 1));

      // no duplicates: questions (so never a part with its parent) and duplicate groups
      const qs = r.items.map((i) => i.questionId);
      expect(new Set(qs).size).toBe(qs.length);
      const gs = qs.map((q) => groups.get(q));
      expect(new Set(gs).size).toBe(gs.length);

      // locked items kept
      for (const id of req.lockedItems) if (byId.has(id)) expect(r.items.some((i) => i.unitId === id)).toBe(true);

      if (req.questionCount?.max !== undefined && req.lockedItems.length <= req.questionCount.max) {
        expect(r.items.length).toBeLessThanOrEqual(req.questionCount.max);
      }

      for (const item of r.items) {
        const u = byId.get(item.unitId)!;
        expect(u).toBeDefined();
        expect(item.marks).toBe(u.marks);
        expect(item.partIds).toEqual(u.partIds);
        if (lockedSet.has(u.id)) continue;
        // eligibility
        expect(u.status === undefined || u.status === "approved").toBe(true);
        expect(u.licenceStatus === undefined || ["permitted", "licensed"].includes(u.licenceStatus)).toBe(true);
        expect(u.syllabusValid).not.toBe(false);
        // parts
        if (!req.allowParts) expect(u.partIds).toBeNull();
        // previously used
        if (req.excludePreviouslyUsed) expect(u.recentlyUsed).toBe(false);
        // excluded topics never appear (as primary topics)
        for (const t of u.primaryTopicIds) {
          for (const ex of req.topics.exclude) expect(within(u.topicPaths[t]!, tree.paths[ex]!)).toBe(false);
        }
        // included topics
        if (req.topics.include.length > 0) {
          const ok = Object.values(u.topicPaths).some((p) => req.topics.include.some((inc) => within(p, tree.paths[inc]!)));
          expect(ok).toBe(true);
        }
        if (req.questionTypes.length > 0) expect(req.questionTypes).toContain(u.typeIds[0]);
        if (req.marksPerQuestion?.min !== undefined) expect(u.marks).toBeGreaterThanOrEqual(req.marksPerQuestion.min);
        if (req.marksPerQuestion?.max !== undefined) expect(u.marks).toBeLessThanOrEqual(req.marksPerQuestion.max);
        if (req.sources?.years) expect(req.sources.years).toContain(u.year);
      }
    }
    // Sanity: most random requests are fully met.
    expect(underTarget).toBeLessThan(cases.length * 0.5);
  }, 60_000);

  it("is deterministic: same pool + request + seed => identical result", () => {
    for (const { pool, request } of cases.filter((c) => c.k % 6 === 0)) {
      const a = generatePaper(pool, request);
      const b = generatePaper(pool, request);
      expect(b).toEqual(a);
    }
  }, 60_000);

  it("parent and part never appear together even when both are attractive", () => {
    const pool: CandidateUnit[] = [];
    const base = makePool(new Rng(5), { questions: 1, partShare: 0 }).pool[0]!;
    for (let q = 0; q < 30; q++) {
      const qid = `q${q}`;
      pool.push({ ...base, id: qid, questionId: qid, marks: 6, contentHash: null, recentlyUsed: false });
      pool.push({ ...base, id: `${qid}-a`, questionId: qid, parentQuestionId: qid, partIds: [`${qid}-a`], marks: 3, contentHash: null, recentlyUsed: false });
      pool.push({ ...base, id: `${qid}-b`, questionId: qid, parentQuestionId: qid, partIds: [`${qid}-b`], marks: 3, contentHash: null, recentlyUsed: false });
    }
    for (let seed = 0; seed < 30; seed++) {
      const r = generatePaper(pool, baseRequest({ targetMarks: 45, difficultyMix: "any", allowParts: true, seed }), { restarts: 5 });
      const qs = r.items.map((i) => i.questionId);
      expect(new Set(qs).size).toBe(qs.length);
      expect(r.totals.totalMarks).toBe(45);
    }
  });
});
