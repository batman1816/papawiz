import { Rng } from "../rng";
import type { CandidateUnit, Difficulty, GenerateRequestInput } from "../index";

export const TYPES = ["multiple_choice", "short_answer", "structured", "calculation", "essay"] as const;

export interface Tree {
  chapters: string[];
  subtopics: Record<string, string[]>;
  paths: Record<string, string>;
}

/** Chapters "c1".."cN", subtopics "c1-s1".. ; ltree paths built from node ids. */
export function makeTree(chapters = 5, subs = 4): Tree {
  const tree: Tree = { chapters: [], subtopics: {}, paths: {} };
  for (let c = 1; c <= chapters; c++) {
    const ch = `c${c}`;
    tree.chapters.push(ch);
    tree.paths[ch] = ch;
    tree.subtopics[ch] = [];
    for (let s = 1; s <= subs; s++) {
      const st = `${ch}-s${s}`;
      tree.subtopics[ch]!.push(st);
      tree.paths[st] = `${ch}.${st}`;
    }
  }
  return tree;
}

function pickWeighted<T>(rng: Rng, items: readonly T[], weights: readonly number[]): T {
  const sum = weights.reduce((a, b) => a + b, 0);
  let x = rng.float() * sum;
  for (let i = 0; i < items.length; i++) {
    x -= weights[i]!;
    if (x < 0) return items[i]!;
  }
  return items[items.length - 1]!;
}

const RANK: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3 };

export interface PoolOptions {
  questions?: number;
  chapters?: number;
  subs?: number;
  partShare?: number;
  dupShare?: number;
  usedShare?: number;
  ineligibleShare?: number;
  difficultyWeights?: [number, number, number];
}

/** A realistic random pool: mixed marks, difficulties, types, topics, parts, duplicates. */
export function makePool(rng: Rng, opts: PoolOptions = {}): { pool: CandidateUnit[]; tree: Tree } {
  const tree = makeTree(opts.chapters ?? 5, opts.subs ?? 4);
  const n = opts.questions ?? 400;
  const pool: CandidateUnit[] = [];
  const hashes: string[] = [];
  for (let q = 0; q < n; q++) {
    const qid = `q${String(q).padStart(5, "0")}`;
    const type = pickWeighted(rng, TYPES, [3, 3, 4, 2, 1]);
    const marks =
      type === "multiple_choice"
        ? 1
        : type === "short_answer"
          ? 1 + rng.int(4)
          : type === "essay"
            ? 6 + rng.int(7)
            : pickWeighted(rng, [3, 4, 5, 6, 7, 8, 9, 10, 12], [2, 3, 3, 3, 2, 2, 1, 1, 1]);
    const difficulty = pickWeighted(rng, ["easy", "medium", "hard"] as const, opts.difficultyWeights ?? [3, 4, 3]);
    const ch = tree.chapters[rng.int(tree.chapters.length)]!;
    const sub = tree.subtopics[ch]![rng.int(tree.subtopics[ch]!.length)]!;
    const topicMarks: Record<string, number> = {};
    const topicPaths: Record<string, string> = { [sub]: tree.paths[sub]! };
    const primary = [sub];
    if (marks >= 4 && rng.float() < 0.25) {
      const ch2 = tree.chapters[rng.int(tree.chapters.length)]!;
      const sub2 = tree.subtopics[ch2]![rng.int(tree.subtopics[ch2]!.length)]!;
      if (sub2 !== sub) {
        const m2 = Math.floor(marks / 3);
        topicMarks[sub] = marks - m2;
        topicMarks[sub2] = m2;
        topicPaths[sub2] = tree.paths[sub2]!;
      } else topicMarks[sub] = marks;
    } else topicMarks[sub] = marks;
    let contentHash = `h${q}`;
    if (hashes.length > 0 && rng.float() < (opts.dupShare ?? 0.05)) contentHash = hashes[rng.int(hashes.length)]!;
    hashes.push(contentHash);
    const year = 2015 + rng.int(10);
    const unit: CandidateUnit = {
      id: qid,
      questionId: qid,
      parentQuestionId: null,
      partIds: null,
      marks,
      difficulty,
      difficultyRank: RANK[difficulty],
      typeIds: [type],
      topicMarks,
      topicPaths,
      primaryTopicIds: primary,
      contentHash,
      duplicateGroup: null,
      year,
      sessionId: `s${year}-${1 + rng.int(2)}`,
      paperNumber: String(1 + rng.int(4)),
      variant: String(1 + rng.int(3)),
      recentlyUsed: rng.float() < (opts.usedShare ?? 0.05),
    };
    if (opts.ineligibleShare && rng.float() < opts.ineligibleShare) {
      const k = rng.int(3);
      if (k === 0) unit.status = "needs_review";
      else if (k === 1) unit.licenceStatus = "restricted";
      else unit.syllabusValid = false;
    }
    pool.push(unit);
    if ((type === "structured" || type === "calculation") && marks >= 4 && rng.float() < (opts.partShare ?? 0.25)) {
      const pm = Math.floor(marks / 2);
      pool.push({
        ...unit,
        id: `${qid}-pa`,
        parentQuestionId: qid,
        partIds: [`${qid}-a`],
        marks: pm,
        topicMarks: { [sub]: pm },
        topicPaths: { [sub]: tree.paths[sub]! },
        partLabels: ["(a)"],
      });
    }
  }
  return { pool, tree };
}

export function baseRequest(overrides: Partial<GenerateRequestInput> = {}): GenerateRequestInput {
  return {
    syllabusVersionId: "sv1",
    title: "Test paper",
    durationMinutes: 90,
    targetMarks: 80,
    topics: { include: [], exclude: [] },
    difficultyMix: { easy: 30, medium: 40, hard: 30 },
    excludePreviouslyUsed: false,
    allowParts: false,
    ordering: "progressive",
    seed: 1,
    ...overrides,
  };
}

/** Minimal unit factory for hand-written cases. */
export function unit(id: string, marks: number, extra: Partial<CandidateUnit> = {}): CandidateUnit {
  const difficulty = extra.difficulty ?? "medium";
  return {
    id,
    questionId: id,
    parentQuestionId: null,
    partIds: null,
    marks,
    difficulty,
    difficultyRank: RANK[difficulty],
    typeIds: ["structured"],
    topicMarks: { t1: marks },
    topicPaths: { t1: "t1" },
    primaryTopicIds: ["t1"],
    contentHash: null,
    duplicateGroup: null,
    year: 2020,
    sessionId: "s1",
    paperNumber: "1",
    variant: "1",
    recentlyUsed: false,
    ...extra,
  };
}
