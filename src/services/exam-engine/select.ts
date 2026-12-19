/**
 * Selection (docs/exam-engine.md §3.4): seeded randomised construction, exact subset-sum fill,
 * swap improvement and restarts. Hard constraints are never broken:
 *   total ≤ targetMarks + allowOverBy, one unit per question (so a part never sits with its
 *   parent), at most questionCount.max units, marks-per-question bounds (applied in the pool),
 *   locked units always kept.
 */
import { ENGINE_CONSTANTS, difficultyIndex, unitBucketMarks, type EngineContext } from "./context";
import { Rng, deriveSeed } from "./rng";
import type { CandidateUnit } from "./types";

const EPS = ENGINE_CONSTANTS.epsilon;

/** Units compiled to flat arrays for fast incremental cost evaluation. */
export interface PreparedUnits {
  units: CandidateUnit[];
  n: number;
  marks: Int32Array;
  question: Int32Array;
  questionCount: number;
  diff: Int8Array;
  type: Int32Array;
  reuse: Uint8Array;
  locked: Uint8Array;
  bStart: Int32Array;
  bIdx: Int32Array;
  bMarks: Float64Array;
}

export function prepareUnits(ctx: EngineContext, units: readonly CandidateUnit[], lockedIds: ReadonlySet<string>): PreparedUnits {
  const n = units.length;
  const marks = new Int32Array(n);
  const question = new Int32Array(n);
  const diff = new Int8Array(n);
  const type = new Int32Array(n);
  const reuse = new Uint8Array(n);
  const locked = new Uint8Array(n);
  const bStart = new Int32Array(n + 1);
  const bi: number[] = [];
  const bm: number[] = [];
  const qMap = new Map<string, number>();
  const typeIndex = new Map(ctx.typeKeys.map((k, i) => [k, i]));
  for (let i = 0; i < n; i++) {
    const u = units[i]!;
    marks[i] = u.marks;
    let q = qMap.get(u.questionId);
    if (q === undefined) {
      q = qMap.size;
      qMap.set(u.questionId, q);
    }
    question[i] = q;
    diff[i] = difficultyIndex(u.difficulty);
    type[i] = typeIndex.get(u.typeIds[0] ?? "") ?? -1;
    reuse[i] = u.recentlyUsed ? 1 : 0;
    locked[i] = lockedIds.has(u.id) ? 1 : 0;
    bStart[i] = bi.length;
    for (const [b, m] of unitBucketMarks(ctx, u)) {
      bi.push(b);
      bm.push(m);
    }
  }
  bStart[n] = bi.length;
  return {
    units: [...units],
    n,
    marks,
    question,
    questionCount: qMap.size,
    diff,
    type,
    reuse,
    locked,
    bStart,
    bIdx: Int32Array.from(bi),
    bMarks: Float64Array.from(bm),
  };
}

/** Mutable selection state with incrementally maintained cost terms. */
class State {
  total = 0;
  count = 0;
  reuse = 0;
  diffDev = 0;
  topicDev = 0;
  typeDev = 0;
  covered = 0;
  readonly dm = new Float64Array(3);
  readonly dt = new Float64Array(3);
  readonly tm: Float64Array;
  readonly tt: Float64Array;
  readonly km: Float64Array;
  readonly kt: Float64Array;
  readonly inSel: Uint8Array;
  readonly qUsed: Uint8Array;
  /** Selected, non-locked unit indices. */
  readonly free: number[] = [];
  readonly all: number[] = [];

  constructor(
    private readonly ctx: EngineContext,
    private readonly p: PreparedUnits,
  ) {
    const d = ctx.diffTargets;
    if (d) {
      this.dt[0] = d.easy;
      this.dt[1] = d.medium;
      this.dt[2] = d.hard;
      this.diffDev = d.easy + d.medium + d.hard;
    }
    this.tm = new Float64Array(ctx.buckets.length);
    this.tt = Float64Array.from(ctx.topicTargets);
    this.topicDev = ctx.topicTargets.reduce((a, b) => a + b, 0);
    this.km = new Float64Array(ctx.typeKeys.length);
    this.kt = Float64Array.from(ctx.typeTargets ?? []);
    this.typeDev = (ctx.typeTargets ?? []).reduce((a, b) => a + b, 0);
    this.inSel = new Uint8Array(p.n);
    this.qUsed = new Uint8Array(p.questionCount);
  }

  /** Update numeric stats only (no membership flags). sign = +1 add, -1 remove. */
  stats(i: number, sign: 1 | -1): void {
    const p = this.p;
    const m = p.marks[i]! * sign;
    this.total += m;
    this.count += sign;
    this.reuse += p.reuse[i]! * sign;
    const d = p.diff[i]!;
    {
      const old = this.dm[d]!;
      const nw = old + m;
      const t = this.dt[d]!;
      this.diffDev += Math.abs(nw - t) - Math.abs(old - t);
      this.dm[d] = nw;
    }
    const k = p.type[i]!;
    if (k >= 0) {
      const old = this.km[k]!;
      const nw = old + m;
      const t = this.kt[k]!;
      this.typeDev += Math.abs(nw - t) - Math.abs(old - t);
      this.km[k] = nw;
    }
    const end = p.bStart[i + 1]!;
    for (let j = p.bStart[i]!; j < end; j++) {
      const b = p.bIdx[j]!;
      const x = p.bMarks[j]! * sign;
      const old = this.tm[b]!;
      const nw = old + x;
      const t = this.tt[b]!;
      this.topicDev += Math.abs(nw - t) - Math.abs(old - t);
      if (old <= EPS && nw > EPS) this.covered++;
      else if (old > EPS && nw <= EPS) this.covered--;
      this.tm[b] = nw;
    }
  }

  add(i: number): void {
    this.stats(i, 1);
    this.inSel[i] = 1;
    this.qUsed[this.p.question[i]!] = 1;
    this.all.push(i);
    if (!this.p.locked[i]) this.free.push(i);
  }

  remove(i: number): void {
    this.stats(i, -1);
    this.inSel[i] = 0;
    this.qUsed[this.p.question[i]!] = 0;
    const a = this.all.indexOf(i);
    if (a >= 0) {
      this.all[a] = this.all[this.all.length - 1]!;
      this.all.pop();
    }
    const f = this.free.indexOf(i);
    if (f >= 0) {
      this.free[f] = this.free[this.free.length - 1]!;
      this.free.pop();
    }
  }

  cost(): number {
    const ctx = this.ctx;
    const w = ctx.weights;
    const gap = ctx.target - this.total;
    let c = gap >= 0 ? w.total * gap : w.over * -gap;
    if (ctx.diffTargets) c += w.difficulty * this.diffDev;
    c += w.topic * this.topicDev + w.cover * (ctx.buckets.length - this.covered);
    if (ctx.typeTargets) c += w.type * this.typeDev;
    c += w.reuse * this.reuse;
    if (this.count < ctx.minCount) c += w.countMin * (ctx.minCount - this.count);
    return c;
  }

  /** Cost after tentatively adding the given units. */
  costWith(a: number, b = -1): number {
    this.stats(a, 1);
    if (b >= 0) this.stats(b, 1);
    const c = this.cost();
    if (b >= 0) this.stats(b, -1);
    this.stats(a, -1);
    return c;
  }

  canTake(i: number, room: number): boolean {
    return this.inSel[i] === 0 && this.qUsed[this.p.question[i]!] === 0 && this.p.marks[i]! <= room;
  }
}

/** Collect up to `k` units from `order`, starting at `start`, that fit the room. */
function collect(st: State, order: Int32Array, start: number, k: number, room: number, out: number[]): number {
  out.length = 0;
  const n = order.length;
  let pos = start;
  for (let scanned = 0; scanned < n && out.length < k; scanned++) {
    const i = order[pos]!;
    pos = pos + 1 === n ? 0 : pos + 1;
    if (st.canTake(i, room)) out.push(i);
  }
  return pos;
}

/**
 * Greedy fill: repeatedly add, from a sample of fitting units, the one with the largest cost
 * reduction per mark (so small units that fix the balance compete fairly with large ones).
 * Returns the units added.
 */
function greedyFill(ctx: EngineContext, st: State, p: PreparedUnits, order: Int32Array, start: number, sampleSize: number): number[] {
  const sample: number[] = [];
  const added: number[] = [];
  let ptr = start;
  while (st.count < ctx.maxCount) {
    const room = ctx.cap - st.total;
    if (room <= 0) break;
    ptr = collect(st, order, ptr, sampleSize, room, sample);
    if (sample.length === 0) break;
    const cur = st.cost();
    let best = -1;
    let bestScore = -EPS;
    for (const i of sample) {
      const score = (st.costWith(i) - cur) / p.marks[i]!;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) break;
    st.add(best);
    added.push(best);
  }
  return added;
}

/**
 * Exact fill: a 0/1 subset-sum DP over (at most dpCandidateLimit) unused units, one per question,
 * minimising the sum of each unit's stand-alone cost change. Picks the reachable sum with the
 * lowest resulting cost (exact target first, because of the total weight).
 */
function fillExact(ctx: EngineContext, st: State, p: PreparedUnits, order: Int32Array, limit: number, start = 0): number[] {
  const room = ctx.cap - st.total;
  const slots = ctx.maxCount - st.count;
  if (room <= 0 || slots <= 0) return [];
  const items: number[] = [];
  const seenQ = new Set<number>();
  const n = order.length;
  for (let k = 0; k < n && items.length < limit; k++) {
    const i = order[(start + k) % n]!;
    if (!st.canTake(i, room)) continue;
    const q = p.question[i]!;
    if (seenQ.has(q)) continue;
    seenQ.add(q);
    items.push(i);
  }
  if (items.length === 0) return [];
  const w = ctx.weights;
  const cur = st.cost();
  const limited = slots < items.length;
  const itemCost = items.map((i) => {
    // Stand-alone change excluding the total-marks term (the DP handles the total).
    const m = p.marks[i]!;
    const gapBefore = ctx.target - st.total;
    const gapAfter = ctx.target - st.total - m;
    const totalDelta =
      (gapAfter >= 0 ? w.total * gapAfter : w.over * -gapAfter) - (gapBefore >= 0 ? w.total * gapBefore : w.over * -gapBefore);
    return st.costWith(i) - cur - totalDelta + (limited ? 0.01 : 0);
  });
  const R = room;
  const best = new Float64Array(R + 1).fill(Infinity);
  const cnt = new Int32Array(R + 1);
  best[0] = 0;
  const take = new Uint8Array(items.length * (R + 1));
  for (let j = 0; j < items.length; j++) {
    const m = p.marks[items[j]!]!;
    const c = itemCost[j]!;
    const row = j * (R + 1);
    for (let s = R; s >= m; s--) {
      const prev = best[s - m]!;
      if (prev === Infinity) continue;
      if (cnt[s - m]! + 1 > slots) continue;
      const v = prev + c;
      if (v < best[s]! - EPS) {
        best[s] = v;
        cnt[s] = cnt[s - m]! + 1;
        take[row + s] = 1;
      }
    }
  }
  let bestS = 0;
  let bestVal = cur;
  for (let s = 1; s <= R; s++) {
    const b = best[s]!;
    if (b === Infinity) continue;
    const gap = ctx.target - st.total - s;
    const total = gap >= 0 ? w.total * gap : w.over * -gap;
    const gap0 = ctx.target - st.total;
    const v = cur - (gap0 >= 0 ? w.total * gap0 : w.over * -gap0) + total + b;
    if (v < bestVal - EPS) {
      bestVal = v;
      bestS = s;
    }
  }
  if (bestS === 0) return [];
  const chosen: number[] = [];
  let s = bestS;
  for (let j = items.length - 1; j >= 0 && s > 0; j--) {
    if (take[j * (R + 1) + s]) {
      chosen.push(items[j]!);
      s -= p.marks[items[j]!]!;
    }
  }
  if (s !== 0) return []; // defensive: reconstruction failed
  const before = st.cost();
  for (const i of chosen) st.add(i);
  if (st.cost() > before + EPS) {
    for (const i of chosen) st.remove(i);
    return [];
  }
  return chosen;
}

/**
 * Improvement moves, each accepted only when the cost falls:
 * - swap: remove one unit, add the best one or two from a sample (one-for-one, two-for-one);
 * - ruin and recreate: remove one or two units, refill greedily and exactly, keep if better.
 */
function improve(ctx: EngineContext, st: State, p: PreparedUnits, order: Int32Array, rng: Rng): void {
  const sample: number[] = [];
  const n = order.length;
  if (n === 0) return;
  for (let it = 0; it < ctx.improveIterations; it++) {
    const cur = st.cost();
    if (cur <= EPS) return;
    if (st.free.length === 0) {
      greedyFill(ctx, st, p, order, rng.int(n), ENGINE_CONSTANTS.improveSample);
      return;
    }
    if (rng.int(2) === 0) {
      // Ruin and recreate.
      const removed: number[] = [];
      const k = st.free.length > 1 && rng.int(2) === 0 ? 2 : 1;
      for (let r = 0; r < k; r++) {
        const out = st.free[rng.int(st.free.length)]!;
        st.remove(out);
        removed.push(out);
      }
      const start = rng.int(n);
      const added = greedyFill(ctx, st, p, order, start, ENGINE_CONSTANTS.improveSample);
      if (st.total < ctx.target) added.push(...fillExact(ctx, st, p, order, ENGINE_CONSTANTS.improveDpLimit, start));
      if (st.cost() < cur - EPS) continue;
      for (const i of added) st.remove(i);
      for (const i of removed) st.add(i);
      continue;
    }
    // Swap.
    const out = st.free[rng.int(st.free.length)]!;
    st.remove(out);
    const room = ctx.cap - st.total;
    collect(st, order, rng.int(n), ENGINE_CONSTANTS.improveSample, room, sample);
    let bestA = -1;
    let bestB = -1;
    let bestCost = cur - EPS;
    for (const i of sample) {
      if (i === out) continue;
      const c = st.costWith(i);
      if (c < bestCost) {
        bestCost = c;
        bestA = i;
        bestB = -1;
      }
    }
    if (st.count + 2 <= ctx.maxCount) {
      const k = Math.min(sample.length, ENGINE_CONSTANTS.improvePairSample);
      for (let a = 0; a < k; a++) {
        const i = sample[a]!;
        if (i === out) continue;
        for (let b = a + 1; b < k; b++) {
          const j = sample[b]!;
          if (j === out || p.question[i] === p.question[j] || p.marks[i]! + p.marks[j]! > room) continue;
          const c = st.costWith(i, j);
          if (c < bestCost) {
            bestCost = c;
            bestA = i;
            bestB = j;
          }
        }
      }
    }
    if (bestA >= 0) {
      st.add(bestA);
      if (bestB >= 0) st.add(bestB);
    } else {
      st.add(out);
    }
  }
}

export interface SelectionOutcome {
  selected: number[];
  cost: number;
  restarts: number;
}

/** Run all restarts and keep the cheapest selection (ties: the earliest restart). */
export function selectUnits(ctx: EngineContext, p: PreparedUnits, seed: number): SelectionOutcome {
  let bestSel: number[] = [];
  let bestCost = Infinity;
  let runs = 0;
  const lockedIdx: number[] = [];
  for (let i = 0; i < p.n; i++) if (p.locked[i]) lockedIdx.push(i);
  const freeIdx: number[] = [];
  for (let i = 0; i < p.n; i++) if (!p.locked[i]) freeIdx.push(i);

  for (let r = 0; r < ctx.restarts; r++) {
    runs++;
    const rng = new Rng(deriveSeed(seed, "restart", r));
    const st = new State(ctx, p);
    for (const i of lockedIdx) st.add(i);
    const order = Int32Array.from(rng.shuffle(freeIdx.slice()));
    greedyFill(ctx, st, p, order, 0, ENGINE_CONSTANTS.constructSample);
    fillExact(ctx, st, p, order, ENGINE_CONSTANTS.dpCandidateLimit);
    improve(ctx, st, p, order, rng);
    if (st.total < ctx.target) fillExact(ctx, st, p, order, ENGINE_CONSTANTS.dpCandidateLimit);
    const c = st.cost();
    if (c < bestCost - EPS) {
      bestCost = c;
      bestSel = st.all.slice();
    }
    if (bestCost <= EPS) break;
  }
  return { selected: bestSel, cost: bestCost === Infinity ? 0 : bestCost, restarts: runs };
}
