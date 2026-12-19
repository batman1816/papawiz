/**
 * Seeded PRNG: xoshiro128** seeded through splitmix32. Pure and deterministic.
 * Same seed => same sequence on every platform (32-bit integer arithmetic only).
 */

export type SeedInput = number | bigint;

const TWO_32 = 4294967296;

/** Fold a non-negative safe integer or a bigint (any size, taken mod 2^64) to 32 bits. */
export function seedTo32(seed: SeedInput): number {
  let lo: number;
  let hi: number;
  if (typeof seed === "bigint") {
    const u = BigInt.asUintN(64, seed);
    lo = Number(u & 0xffffffffn);
    hi = Number(u >> 32n);
  } else {
    if (!Number.isSafeInteger(seed)) throw new RangeError(`Seed must be a safe integer, got ${seed}`);
    lo = seed >>> 0;
    hi = Math.floor(seed / TWO_32) >>> 0;
  }
  return (lo ^ Math.imul(hi, 0x9e3779b1) ^ (hi >>> 7)) >>> 0;
}

/** One splitmix32 step: returns the mixed output for `state` (state advanced by the golden gamma). */
export function splitmix32(state: number): number {
  let z = (state + 0x9e3779b9) | 0;
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
  return (z ^ (z >>> 15)) >>> 0;
}

/** FNV-1a 32-bit hash of a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Derive an independent 32-bit seed from a seed and labels (e.g. deriveSeed(seed, "restart", 3)). */
export function deriveSeed(seed: SeedInput, ...labels: Array<string | number>): number {
  let h = splitmix32(seedTo32(seed));
  for (const label of labels) {
    const v = typeof label === "string" ? hashString(label) : seedTo32(label);
    h = splitmix32((h ^ v) >>> 0);
  }
  return h;
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export class Rng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: SeedInput) {
    let st = seedTo32(seed);
    const next = () => {
      const out = splitmix32(st);
      st = (st + 0x9e3779b9) | 0;
      return out;
    };
    this.s0 = next();
    this.s1 = next();
    this.s2 = next();
    this.s3 = next();
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) this.s0 = 1;
  }

  /** Next uint32 (xoshiro128**). */
  nextU32(): number {
    const result = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;
    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;
    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = rotl(this.s3, 11);
    return result;
  }

  /** Float in [0, 1). */
  float(): number {
    return this.nextU32() / TWO_32;
  }

  /** Unbiased integer in [0, n). */
  int(n: number): number {
    if (!Number.isInteger(n) || n <= 0 || n > TWO_32) throw new RangeError(`int(n) needs 1 <= n <= 2^32, got ${n}`);
    const limit = TWO_32 - (TWO_32 % n);
    let x = this.nextU32();
    while (x >= limit) x = this.nextU32();
    return x % n;
  }

  /** Shuffle in place (Fisher–Yates) and return the same array. */
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const tmp = arr[i]!;
      arr[i] = arr[j]!;
      arr[j] = tmp;
    }
    return arr;
  }

  /** k distinct elements in random order (k clamped to the length). Does not modify `arr`. */
  sample<T>(arr: readonly T[], k: number): T[] {
    const copy = arr.slice();
    const m = Math.min(Math.max(0, Math.floor(k)), copy.length);
    for (let i = 0; i < m; i++) {
      const j = i + this.int(copy.length - i);
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    return copy.slice(0, m);
  }
}
