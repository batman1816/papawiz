import { describe, expect, it } from "vitest";
import { DEMO_BANK, DEMO_TOPICS, DIFFS, paperMinutes, pickDemoPaper, vibeBudget, type Subject, type Vibe } from "@/features/landing/demoBank";

const VIBE_LIST: Vibe[] = ["chill", "balanced", "sweaty"];
const SUBJECTS: Subject[] = ["maths", "physics"];

/** Every non-empty subset of a list. */
function subsets<T>(xs: T[]): T[][] {
  const out: T[][] = [];
  for (let m = 1; m < 1 << xs.length; m++) out.push(xs.filter((_, i) => m & (1 << i)));
  return out;
}

/** Largest total <= target reachable by some subset of `marks` (brute-force reference). */
function bestReachable(marks: number[], target: number) {
  let reach = new Set([0]);
  for (const m of marks) reach = new Set([...reach, ...[...reach].map((s) => s + m).filter((s) => s <= target)]);
  return Math.max(...reach);
}

describe("demo bank content", () => {
  it("has unique ids and every topic has easy, medium and hard questions", () => {
    expect(new Set(DEMO_BANK.map((q) => q.id)).size).toBe(DEMO_BANK.length);
    for (const s of SUBJECTS)
      for (const t of DEMO_TOPICS[s])
        for (const d of DIFFS) expect(DEMO_BANK.some((q) => q.subject === s && q.topic === t && q.diff === d), `${s}/${t}/${d}`).toBe(true);
  });

  it("parts add up to the question's marks and every question has a mark-scheme answer", () => {
    for (const q of DEMO_BANK) {
      expect(q.marks, q.id).toBeGreaterThan(0);
      if (q.parts) {
        expect(q.parts.reduce((s, p) => s + p.marks, 0), q.id).toBe(q.marks);
        for (const p of q.parts) expect(p.answer.length, q.id).toBeGreaterThan(0);
        expect(q.answer, q.id).toBeUndefined();
      } else {
        expect(q.text.length, q.id).toBeGreaterThan(0);
        expect(q.answer?.length ?? 0, q.id).toBeGreaterThan(0);
      }
    }
  });

  it("numeric mark-scheme answers are right", () => {
    const deg = Math.PI / 180;
    const ans = (id: string, part?: number) => {
      const q = DEMO_BANK.find((x) => x.id === id)!;
      return part === undefined ? q.answer! : q.parts![part]!.answer;
    };
    const has = (text: string, value: string) => expect(text).toContain(value);
    // maths
    has(ans("a1"), `x = ${(37 - 9) / 4}`);
    has(ans("a3", 0), String(3 * 10 + 4));
    has(ans("a3", 1), `n = ${(100 - 4) / 3}`);
    has(ans("a5", 1), String((26 - 2) / 4));
    for (const [x, y] of [[3, 1], [-1, 9]] as const) {
      expect(2 * x + y).toBe(7);
      expect(x * x + y).toBe(10);
    }
    for (const x of [2, 3]) expect(x * x - 5 * x + 6).toBe(0);
    has(ans("g1"), `${180 - 360 / 6}°`);
    has(ans("g2"), `${0.5 * (7 + 13) * 5} cm²`);
    has(ans("g3"), `${Math.sqrt(6.5 ** 2 - 2.5 ** 2)} m`);
    has(ans("g4", 0), `${4 ** 2 * 9}π`);
    has(ans("g4", 1), `${2 * 4 * 9}π`);
    has(ans("g5"), `${(120 / 360) * 36}π`);
    has(ans("g6", 0), `${Math.sqrt(64 + 121 - 176 * Math.cos(52 * deg)).toPrecision(3)} cm`);
    has(ans("g6", 1), `${(0.5 * 8 * 11 * Math.sin(52 * deg)).toFixed(1)} cm²`);
    has(ans("g7"), `${80 * 1.5 ** 3} cm³`);
    has(ans("p2"), String(0.35 * 200));
    has(ans("p3"), String(2 * 0.6 * 0.4));
    expect((5 / 8) * (4 / 7)).toBeCloseTo(5 / 14);
    expect((5 / 8) * (3 / 7) * 2).toBeCloseTo(15 / 28);
    expect(0.4 + 0.5 - 0.7).toBeCloseTo(0.4 * 0.5);
    has(ans("p6", 0), `= ${18 + 14 + 5 - 30}`);
    expect(2 ** 3 * 3 ** 2 * 5).toBe(360);
    expect(3.2e5 * 4e-2).toBeCloseTo(1.28e4);
    has(ans("n4", 0), `£${(480 * 1.15 * 0.85).toFixed(2)}`);
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    has(ans("n5"), `HCF = ${gcd(84, 120)}`);
    has(ans("n5"), `LCM = ${(84 * 120) / gcd(84, 120)}`);
    expect(47 / 99).toBeCloseTo(0.474747, 6);
    expect(gcd(47, 99)).toBe(1);
    expect((3 + Math.SQRT2) * (3 - Math.SQRT2) + Math.sqrt(8)).toBeCloseTo(7 + 2 * Math.SQRT2);
    // physics
    has(ans("f2"), `${3 * 4} N`);
    has(ans("f3"), `${1800 / 360}`);
    has(ans("f4", 0), `${2 / 0.04} N/m`);
    expect(0.5 * 50 * 0.04 ** 2).toBeCloseTo(0.04);
    has(ans("f5", 0), `${24 / 8}`);
    has(ans("f5", 1), `${1500 * 3} N`);
    has(ans("f5", 2), `${0.5 * 24 * 8} m`);
    expect(0.5 * 1200 * 20 ** 2).toBe(240000);
    has(ans("f6", 1), `${240000 / 40} N`);
    has(ans("e2"), `${12 / 0.5} Ω`);
    expect(1 / (1 / 6 + 1 / 3)).toBeCloseTo(2);
    has(ans("e5"), `${(0.06 * 5 * 7 * 30).toFixed(0)}p`);
    expect(2000 * 180).toBe(360000);
    has(ans("e6", 1), `${Math.round(360000 / 230 / 10) * 10} C`);
    has(ans("e7"), `${0.25 ** 2 * 40 * 120} J`);
    has(ans("w2"), `${50 * 6} m/s`);
    has(ans("w4"), `${(340 * 0.5) / 2} m`);
    has(ans("w5", 0), `${(Math.asin(Math.sin(40 * deg) / 1.5) / deg).toFixed(1)}°`);
    has(ans("w5", 1), `${(Math.asin(1 / 1.5) / deg).toFixed(1)}°`);
    has(ans("k1"), `${0.5 * 0.2 * 100} J`);
    has(ans("k2"), `${Math.round(50 * 9.8 * 12)} J`);
    expect(2 * 900 * 25).toBe(45000);
    has(ans("k5"), `${(144 / 19.6).toFixed(1)} m`);
    has(ans("k6", 0), `${Math.round(40 * 9.8 * 5)} J`);
    has(ans("k6", 2), `${Math.round((1960 / 3200) * 100)}%`);
  });
});

describe("pickDemoPaper", () => {
  const cases: { subject: Subject; topics: string[] }[] = SUBJECTS.flatMap((subject) => subsets(DEMO_TOPICS[subject]).map((topics) => ({ subject, topics })));

  it("never goes over the total, never repeats, stays on topic, and is honest about shortfall", () => {
    for (const { subject, topics } of cases)
      for (let marks = 10; marks <= 50; marks += 5)
        for (const vibe of VIBE_LIST)
          for (let seed = 0; seed < 12; seed++) {
            const p = pickDemoPaper({ subject, topics, marks, vibe, seed });
            const tag = `${subject} ${topics.join("+")} ${marks} ${vibe} #${seed}`;
            expect(p.total, tag).toBeLessThanOrEqual(marks);
            expect(p.questions.reduce((s, q) => s + q.marks, 0), tag).toBe(p.total);
            expect(new Set(p.questions.map((q) => q.id)).size, tag).toBe(p.questions.length);
            for (const q of p.questions) {
              expect(q.subject, tag).toBe(subject);
              expect(topics, tag).toContain(q.topic);
            }
            expect(DIFFS.reduce((s, d) => s + p.requested[d], 0), tag).toBe(marks);
            expect(DIFFS.reduce((s, d) => s + p.achieved[d], 0), tag).toBe(p.total);
            const pool = DEMO_BANK.filter((q) => q.subject === subject && topics.includes(q.topic));
            expect(p.available, tag).toBe(pool.reduce((s, q) => s + q.marks, 0));
            // the paper is as full as it can possibly be without going over
            expect(p.total, tag).toBe(bestReachable(pool.map((q) => q.marks), marks));
            if (p.total === marks) expect(p.shortfall, tag).toBeNull();
            else {
              expect(p.shortfall?.missing, tag).toBe(marks - p.total);
              expect(p.shortfall?.kind, tag).toBe(p.available < marks ? "pool" : "fit");
            }
          }
  });

  it("is deterministic per seed and varies across seeds", () => {
    const opts = { subject: "maths" as const, topics: DEMO_TOPICS.maths, marks: 30, vibe: "balanced" as const };
    const ids = (seed: number) => pickDemoPaper({ ...opts, seed }).questions.map((q) => q.id).join(",");
    expect(ids(2026)).toBe(ids(2026));
    const seen = new Set(Array.from({ length: 10 }, (_, i) => ids(i)));
    expect(seen.size).toBeGreaterThan(5);
  });

  it("hits the full total whenever the chosen topics have room", () => {
    for (const subject of SUBJECTS)
      for (let marks = 10; marks <= 50; marks += 5)
        for (const vibe of VIBE_LIST)
          for (let seed = 0; seed < 20; seed++) expect(pickDemoPaper({ subject, topics: DEMO_TOPICS[subject], marks, vibe, seed }).total).toBe(marks);
  });

  it("leans the way the vibe asks", () => {
    let chillEasy = 0;
    let sweatyEasy = 0;
    let chillHard = 0;
    let sweatyHard = 0;
    for (let seed = 0; seed < 40; seed++) {
      const c = pickDemoPaper({ subject: "physics", topics: DEMO_TOPICS.physics, marks: 30, vibe: "chill", seed });
      const s = pickDemoPaper({ subject: "physics", topics: DEMO_TOPICS.physics, marks: 30, vibe: "sweaty", seed });
      chillEasy += c.achieved.easy;
      sweatyEasy += s.achieved.easy;
      chillHard += c.achieved.hard;
      sweatyHard += s.achieved.hard;
    }
    expect(chillEasy).toBeGreaterThan(sweatyEasy);
    expect(sweatyHard).toBeGreaterThan(chillHard);
  });

  it("splits budgets that always add up", () => {
    for (let m = 0; m <= 60; m++) for (const v of VIBE_LIST) expect(DIFFS.reduce((s, d) => s + vibeBudget(m, v)[d], 0)).toBe(m);
    expect(paperMinutes(30)).toBe(40);
    expect(paperMinutes(10)).toBe(15);
  });
});
