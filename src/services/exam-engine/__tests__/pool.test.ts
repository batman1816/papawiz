import { describe, expect, it } from "vitest";
import { buildDuplicateGroups, filterPool } from "../pool";
import { parseRequest } from "../schema";
import { TopicResolver } from "../topics";
import type { CandidateUnit } from "../types";
import { baseRequest, unit } from "./helpers";

const paths: Record<string, string> = {
  alg: "alg",
  "alg-lin": "alg.alg-lin",
  "alg-quad": "alg.alg-quad",
  geo: "geo",
  "geo-tri": "geo.geo-tri",
};

function topical(id: string, marks: number, topics: string[], primary = topics.slice(0, 1), extra: Partial<CandidateUnit> = {}) {
  const topicMarks: Record<string, number> = {};
  const topicPaths: Record<string, string> = {};
  for (const t of topics) {
    topicMarks[t] = marks / topics.length;
    topicPaths[t] = paths[t]!;
  }
  return unit(id, marks, { topicMarks, topicPaths, primaryTopicIds: primary, ...extra });
}

function run(pool: CandidateUnit[], overrides: Parameters<typeof baseRequest>[0] = {}, seed = 1, locked: string[] = []) {
  const request = parseRequest(baseRequest(overrides));
  return filterPool(pool, request, { seed, resolver: new TopicResolver(pool, paths), lockedUnitIds: locked });
}

const ids = (units: CandidateUnit[]) => units.map((u) => u.id).sort();

describe("candidate pool", () => {
  const pool = [
    topical("q1", 4, ["alg-lin"]),
    topical("q2", 5, ["alg-quad"]),
    topical("q3", 6, ["geo-tri"]),
    topical("q4", 6, ["geo-tri", "alg-lin"]), // primary geo, secondary algebra
    topical("q5", 3, ["alg-lin", "geo-tri"], ["alg-lin"]),
  ];

  it("includes whole subtrees of chosen topics", () => {
    expect(ids(run(pool, { topics: { include: ["alg"], exclude: [] } }).candidates)).toEqual(["q1", "q2", "q4", "q5"]);
    expect(ids(run(pool, { topics: { include: ["alg-quad"], exclude: [] } }).candidates)).toEqual(["q2"]);
    expect(ids(run(pool).candidates)).toEqual(["q1", "q2", "q3", "q4", "q5"]);
  });

  it("excludes questions whose primary topic is in an excluded subtree", () => {
    const r = run(pool, { topics: { include: ["alg"], exclude: ["geo"] } });
    // q4 is primarily geometry -> excluded; q5 is primarily algebra -> kept.
    expect(ids(r.candidates)).toEqual(["q1", "q2", "q5"]);
    expect(ids(run(pool, { topics: { include: ["alg"], exclude: ["alg-lin"] } }).candidates)).toEqual(["q2", "q4"]);
  });

  it("matches by label when a node's path is unknown", () => {
    const p = [unit("x", 3, { topicMarks: { n2: 3 }, topicPaths: { n2: "n0.n1.n2" }, primaryTopicIds: ["n2"] })];
    const request = parseRequest(baseRequest({ topics: { include: ["n1"], exclude: [] } }));
    expect(filterPool(p, request, { seed: 1, resolver: new TopicResolver(p) }).candidates).toHaveLength(1);
  });

  it("filters types, sources and marks per question", () => {
    const p = [
      unit("a", 2, { typeIds: ["multiple_choice"], year: 2019 }),
      unit("b", 5, { typeIds: ["structured"], year: 2020, sessionId: "s2" }),
      unit("c", 9, { typeIds: ["structured"], year: 2021, paperNumber: "2", variant: "3" }),
    ];
    expect(ids(run(p, { questionTypes: ["structured"] }).candidates)).toEqual(["b", "c"]);
    expect(ids(run(p, { sources: { years: [2019, 2021] } }).candidates)).toEqual(["a", "c"]);
    expect(ids(run(p, { sources: { sessionIds: ["s2"] } }).candidates)).toEqual(["b"]);
    expect(ids(run(p, { sources: { paperNumbers: ["2"], variants: ["3"] } }).candidates)).toEqual(["c"]);
    expect(ids(run(p, { marksPerQuestion: { min: 3, max: 8 } }).candidates)).toEqual(["b"]);
    const r = run(p, { questionTypes: ["structured"], sources: { years: [2021] } });
    expect(r.stats.removed.type).toBe(1);
    expect(r.stats.removed.source).toBe(1);
  });

  it("drops unapproved, unlicensed, version-invalid and malformed units", () => {
    const p = [
      unit("ok", 3, { status: "approved", licenceStatus: "licensed", syllabusValid: true }),
      unit("draft", 3, { status: "draft" }),
      unit("restricted", 3, { licenceStatus: "restricted" }),
      unit("invalid", 3, { syllabusValid: false }),
      unit("zero", 0),
      unit("frac", 2.5),
    ];
    const r = run(p);
    expect(ids(r.candidates)).toEqual(["ok"]);
    expect(r.stats.removed.ineligible).toBe(3);
    expect(r.stats.removed.invalid).toBe(2);
  });

  it("excludes previously used questions and their duplicates only when asked", () => {
    const p = [unit("a", 3, { recentlyUsed: true, contentHash: "h" }), unit("b", 3, { contentHash: "h" }), unit("c", 3)];
    expect(ids(run(p, { excludePreviouslyUsed: true }).candidates)).toEqual(["c"]);
    expect(run(p, { excludePreviouslyUsed: false }).candidates).toHaveLength(2);
  });

  it("collapses duplicate groups (hash and duplicate_of, transitively), picking by seed", () => {
    const p = [
      unit("a", 3, { contentHash: "h1" }),
      unit("b", 3, { contentHash: "h1", duplicateGroup: "g" }),
      unit("c", 3, { duplicateGroup: "g" }),
      unit("d", 3),
    ];
    const groups = buildDuplicateGroups(p);
    expect(groups.get("a")).toBe("a");
    expect(groups.get("c")).toBe("a");
    expect(groups.get("d")).toBe("d");
    const picks = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      const r = run(p, {}, seed);
      expect(r.candidates).toHaveLength(2);
      expect(r.stats.removed.duplicate).toBe(2);
      picks.add(ids(r.candidates).join(","));
      expect(ids(run(p, {}, seed).candidates)).toEqual(ids(r.candidates)); // deterministic
    }
    expect(picks.size).toBe(3);
  });

  it("offers part units only when allowParts is on", () => {
    const p = [unit("q", 8), unit("q-a", 4, { questionId: "q", parentQuestionId: "q", partIds: ["qa"] })];
    expect(ids(run(p).candidates)).toEqual(["q"]);
    expect(ids(run(p, { allowParts: true }).candidates)).toEqual(["q", "q-a"]);
  });

  it("separates locked units and blocks their duplicate group", () => {
    const p = [unit("a", 3, { contentHash: "h" }), unit("b", 3, { contentHash: "h" }), unit("c", 3, { status: "draft" })];
    const r = run(p, {}, 1, ["a", "c", "gone"]);
    expect(ids(r.locked)).toEqual(["a", "c"]);
    expect(r.candidates).toHaveLength(0);
    expect(r.missingLocked).toEqual(["gone"]);
  });

  it("does not depend on the order of the input pool", () => {
    const p = [unit("a", 3, { contentHash: "h" }), unit("b", 3, { contentHash: "h" }), unit("c", 4)];
    for (let seed = 0; seed < 10; seed++) {
      expect(ids(run([...p].reverse(), {}, seed).candidates)).toEqual(ids(run(p, {}, seed).candidates));
    }
  });
});
