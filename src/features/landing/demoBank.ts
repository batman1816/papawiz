/**
 * A small bank of ORIGINAL sample questions for the landing-page demo only.
 * They were written for PapaWiz and are not taken from any exam board's papers.
 * The real product draws from the verified question bank (see docs/database.md).
 *
 * Every question carries a short mark-scheme answer. The numbers in them are
 * re-checked by tests/demoBank.test.ts, so if you edit one here, update the check too.
 */
export type Diff = "easy" | "medium" | "hard";
export type Subject = "maths" | "physics";

/** One lettered part of a question: (a), (b), ... */
export type DemoPart = { text: string; marks: number; answer: string };

export type DemoQ = {
  id: string;
  subject: Subject;
  topic: string;
  diff: Diff;
  /** Total marks for the question (equals the sum of its parts when it has parts). */
  marks: number;
  /** The stem. For a single-part question this is the whole question; may be empty when parts say it all. */
  text: string;
  /** Mark-scheme answer for a single-part question. */
  answer?: string;
  parts?: DemoPart[];
};

export const DEMO_TOPICS: Record<Subject, string[]> = {
  maths: ["algebra", "geometry", "probability", "number"],
  physics: ["forces", "electricity", "waves", "energy"],
};

export const DEMO_BANK: DemoQ[] = [
  // ───────────── maths · algebra ─────────────
  { id: "a1", subject: "maths", topic: "algebra", diff: "easy", marks: 2, text: "Solve 4x + 9 = 37.", answer: "4x = 28, so x = 7" },
  { id: "a2", subject: "maths", topic: "algebra", diff: "easy", marks: 2, text: "Factorise fully 6x² − 15x.", answer: "3x(2x − 5)" },
  {
    id: "a3", subject: "maths", topic: "algebra", diff: "easy", marks: 3,
    text: "The nth term of a sequence is 3n + 4.",
    parts: [
      { text: "Write down the 10th term.", marks: 1, answer: "34" },
      { text: "Is 100 a term of this sequence? Show how you decide.", marks: 2, answer: "3n + 4 = 100 gives n = 32, a whole number, so yes (the 32nd term)" },
    ],
  },
  { id: "a4", subject: "maths", topic: "algebra", diff: "medium", marks: 2, text: "Expand and simplify (2x − 3)(x + 5).", answer: "2x² + 10x − 3x − 15 = 2x² + 7x − 15" },
  {
    id: "a5", subject: "maths", topic: "algebra", diff: "medium", marks: 4,
    text: "Here is a formula: v = u + at.",
    parts: [
      { text: "Make t the subject of the formula.", marks: 2, answer: "t = (v − u) / a" },
      { text: "Find t when v = 26, u = 2 and a = 4.", marks: 2, answer: "t = (26 − 2) / 4 = 6" },
    ],
  },
  {
    id: "a6", subject: "maths", topic: "algebra", diff: "medium", marks: 4,
    text: "",
    parts: [
      { text: "Solve x² − 5x + 6 = 0.", marks: 2, answer: "(x − 2)(x − 3) = 0, so x = 2 or x = 3" },
      { text: "Hence solve x² − 5x + 6 < 0.", marks: 2, answer: "2 < x < 3" },
    ],
  },
  { id: "a7", subject: "maths", topic: "algebra", diff: "hard", marks: 5, text: "Solve the simultaneous equations 2x + y = 7 and x² + y = 10.", answer: "y = 7 − 2x, so x² − 2x − 3 = 0, (x − 3)(x + 1) = 0: x = 3, y = 1 or x = −1, y = 9" },
  { id: "a8", subject: "maths", topic: "algebra", diff: "hard", marks: 4, text: "Show that (n + 3)² − (n − 1)² is always a multiple of 8 for any integer n.", answer: "n² + 6n + 9 − (n² − 2n + 1) = 8n + 8 = 8(n + 1), a multiple of 8" },

  // ───────────── maths · geometry ─────────────
  { id: "g1", subject: "maths", topic: "geometry", diff: "easy", marks: 2, text: "Find the size of each interior angle of a regular hexagon.", answer: "exterior = 360° ÷ 6 = 60°, so interior = 120°" },
  { id: "g2", subject: "maths", topic: "geometry", diff: "easy", marks: 2, text: "A trapezium has parallel sides 7 cm and 13 cm, which are 5 cm apart. Find its area.", answer: "½ × (7 + 13) × 5 = 50 cm²" },
  { id: "g3", subject: "maths", topic: "geometry", diff: "medium", marks: 3, text: "A ladder 6.5 m long leans against a vertical wall. Its foot is 2.5 m from the wall. How high up the wall does it reach?", answer: "√(6.5² − 2.5²) = √36 = 6 m" },
  {
    id: "g4", subject: "maths", topic: "geometry", diff: "medium", marks: 4,
    text: "A cylinder has radius 4 cm and height 9 cm.",
    parts: [
      { text: "Find its volume. Give your answer in terms of π.", marks: 2, answer: "π × 4² × 9 = 144π cm³" },
      { text: "Find its curved surface area in terms of π.", marks: 2, answer: "2π × 4 × 9 = 72π cm²" },
    ],
  },
  { id: "g5", subject: "maths", topic: "geometry", diff: "medium", marks: 3, text: "A sector of a circle has radius 6 cm and angle 120°. Find its area in terms of π.", answer: "(120 ÷ 360) × π × 6² = 12π cm²" },
  {
    id: "g6", subject: "maths", topic: "geometry", diff: "hard", marks: 5,
    text: "In triangle PQR, PQ = 8 cm, QR = 11 cm and angle PQR = 52°.",
    parts: [
      { text: "Calculate PR. Give your answer to 3 significant figures.", marks: 3, answer: "PR² = 8² + 11² − 2 × 8 × 11 × cos 52° = 76.64…, so PR = 8.75 cm" },
      { text: "Calculate the area of triangle PQR.", marks: 2, answer: "½ × 8 × 11 × sin 52° = 34.7 cm²" },
    ],
  },
  { id: "g7", subject: "maths", topic: "geometry", diff: "hard", marks: 3, text: "Two mathematically similar cones have heights 6 cm and 9 cm. The smaller cone has volume 80 cm³. Find the volume of the larger cone.", answer: "length factor 1.5, volume factor 1.5³ = 3.375, so 80 × 3.375 = 270 cm³" },

  // ───────────── maths · probability ─────────────
  { id: "p1", subject: "maths", topic: "probability", diff: "easy", marks: 1, text: "A fair dice is rolled. Write down the probability of rolling a prime number.", answer: "3/6 = 1/2 (primes 2, 3, 5)" },
  { id: "p2", subject: "maths", topic: "probability", diff: "easy", marks: 1, text: "A spinner lands on green with probability 0.35. It is spun 200 times. Estimate the number of greens.", answer: "0.35 × 200 = 70" },
  { id: "p3", subject: "maths", topic: "probability", diff: "medium", marks: 2, text: "A biased coin lands heads with probability 0.6. It is thrown twice. Find the probability of exactly one head.", answer: "2 × 0.6 × 0.4 = 0.48" },
  {
    id: "p4", subject: "maths", topic: "probability", diff: "medium", marks: 5,
    text: "A bag has 5 red and 3 blue counters. Two counters are taken at random without replacement.",
    parts: [
      { text: "Find the probability that both are red.", marks: 2, answer: "5/8 × 4/7 = 20/56 = 5/14" },
      { text: "Find the probability that they are different colours.", marks: 3, answer: "5/8 × 3/7 + 3/8 × 5/7 = 30/56 = 15/28" },
    ],
  },
  { id: "p5", subject: "maths", topic: "probability", diff: "hard", marks: 3, text: "P(A) = 0.4, P(B) = 0.5 and P(A ∪ B) = 0.7. Are A and B independent? Show your working.", answer: "P(A ∩ B) = 0.4 + 0.5 − 0.7 = 0.2 = 0.4 × 0.5, so yes, independent" },
  {
    id: "p6", subject: "maths", topic: "probability", diff: "hard", marks: 4,
    text: "In a class of 30 students, 18 study French, 14 study Spanish and 5 study neither.",
    parts: [
      { text: "How many students study both languages?", marks: 2, answer: "18 + 14 + 5 − 30 = 7" },
      { text: "A student who studies French is picked at random. Find the probability they also study Spanish.", marks: 2, answer: "7/18" },
    ],
  },

  // ───────────── maths · number ─────────────
  { id: "n1", subject: "maths", topic: "number", diff: "easy", marks: 2, text: "Write 360 as a product of its prime factors.", answer: "2³ × 3² × 5" },
  { id: "n2", subject: "maths", topic: "number", diff: "easy", marks: 1, text: "Round 0.04768 to 2 significant figures.", answer: "0.048" },
  { id: "n3", subject: "maths", topic: "number", diff: "medium", marks: 2, text: "Work out (3.2 × 10⁵) × (4 × 10⁻²). Give your answer in standard form.", answer: "12.8 × 10³ = 1.28 × 10⁴" },
  {
    id: "n4", subject: "maths", topic: "number", diff: "medium", marks: 3,
    text: "£480 is increased by 15%. The result is then decreased by 15%.",
    parts: [
      { text: "Work out the final amount.", marks: 2, answer: "480 × 1.15 = 552, then 552 × 0.85 = £469.20" },
      { text: "Explain why the answer is not £480.", marks: 1, answer: "the 15% decrease is taken from a bigger amount (£552), so more comes off than was added" },
    ],
  },
  { id: "n5", subject: "maths", topic: "number", diff: "medium", marks: 3, text: "Find the highest common factor and the lowest common multiple of 84 and 120.", answer: "84 = 2² × 3 × 7, 120 = 2³ × 3 × 5: HCF = 12, LCM = 840" },
  { id: "n6", subject: "maths", topic: "number", diff: "hard", marks: 3, text: "Write 0.474747… as a fraction in its simplest form.", answer: "x = 0.4747…, 100x − x = 47, so x = 47/99" },
  { id: "n7", subject: "maths", topic: "number", diff: "hard", marks: 3, text: "Write (3 + √2)(3 − √2) + √8 in the form a + b√2.", answer: "9 − 2 + 2√2 = 7 + 2√2" },

  // ───────────── physics · forces ─────────────
  { id: "f1", subject: "physics", topic: "forces", diff: "easy", marks: 1, text: "State Newton's third law of motion.", answer: "when two objects interact, they exert equal and opposite forces on each other" },
  { id: "f2", subject: "physics", topic: "forces", diff: "easy", marks: 2, text: "A 3.0 kg box accelerates at 4.0 m/s². Calculate the resultant force on it.", answer: "F = ma = 3.0 × 4.0 = 12 N" },
  { id: "f3", subject: "physics", topic: "forces", diff: "medium", marks: 3, text: "A cyclist travels 1.8 km in 6 minutes. Calculate the average speed in m/s.", answer: "1800 m ÷ 360 s = 5.0 m/s" },
  {
    id: "f4", subject: "physics", topic: "forces", diff: "medium", marks: 4,
    text: "A spring stretches by 4.0 cm when a 2.0 N weight hangs from it. The spring obeys Hooke's law.",
    parts: [
      { text: "Calculate the spring constant in N/m.", marks: 2, answer: "k = F ÷ x = 2.0 ÷ 0.040 = 50 N/m" },
      { text: "Calculate the elastic potential energy stored in the spring.", marks: 2, answer: "½ × 50 × 0.040² = 0.040 J" },
    ],
  },
  {
    id: "f5", subject: "physics", topic: "forces", diff: "hard", marks: 5,
    text: "A car of mass 1500 kg accelerates uniformly from rest to 24 m/s in 8.0 s.",
    parts: [
      { text: "Calculate its acceleration.", marks: 2, answer: "a = 24 ÷ 8.0 = 3.0 m/s²" },
      { text: "Calculate the resultant force on the car.", marks: 1, answer: "F = 1500 × 3.0 = 4500 N" },
      { text: "Calculate the distance it travels in this time.", marks: 2, answer: "½ × 24 × 8.0 = 96 m" },
    ],
  },
  {
    id: "f6", subject: "physics", topic: "forces", diff: "hard", marks: 5,
    text: "A car of mass 1200 kg brakes from 20 m/s to rest in a distance of 40 m.",
    parts: [
      { text: "Calculate the kinetic energy of the car at 20 m/s.", marks: 2, answer: "½ × 1200 × 20² = 240 000 J" },
      { text: "Calculate the average braking force.", marks: 3, answer: "work done = F × d, so F = 240 000 ÷ 40 = 6000 N" },
    ],
  },

  // ───────────── physics · electricity ─────────────
  { id: "e1", subject: "physics", topic: "electricity", diff: "easy", marks: 1, text: "Name the unit of electric charge.", answer: "coulomb (C)" },
  { id: "e2", subject: "physics", topic: "electricity", diff: "easy", marks: 2, text: "A 12 V supply drives a current of 0.50 A through a resistor. Calculate the resistance.", answer: "R = V ÷ I = 12 ÷ 0.50 = 24 Ω" },
  { id: "e3", subject: "physics", topic: "electricity", diff: "medium", marks: 2, text: "Resistors of 6.0 Ω and 3.0 Ω are connected in parallel. Calculate the combined resistance.", answer: "1/R = 1/6 + 1/3 = 1/2, so R = 2.0 Ω" },
  {
    id: "e4", subject: "physics", topic: "electricity", diff: "medium", marks: 4,
    text: "A 9.0 V battery is connected to a 4.0 Ω resistor and a 5.0 Ω resistor in series.",
    parts: [
      { text: "Calculate the total resistance.", marks: 1, answer: "4.0 + 5.0 = 9.0 Ω" },
      { text: "Calculate the current in the circuit.", marks: 2, answer: "I = V ÷ R = 9.0 ÷ 9.0 = 1.0 A" },
      { text: "Calculate the potential difference across the 5.0 Ω resistor.", marks: 1, answer: "V = IR = 1.0 × 5.0 = 5.0 V" },
    ],
  },
  { id: "e5", subject: "physics", topic: "electricity", diff: "medium", marks: 3, text: "A 60 W lamp is switched on for 5 hours every day. Electricity costs 30p per kWh. Calculate the cost of running the lamp for 7 days.", answer: "0.060 kW × 5 h × 7 = 2.1 kWh, and 2.1 × 30p = 63p" },
  {
    id: "e6", subject: "physics", topic: "electricity", diff: "hard", marks: 4,
    text: "A 2.0 kW kettle is connected to the 230 V mains and runs for 3 minutes.",
    parts: [
      { text: "Calculate the energy transferred.", marks: 2, answer: "E = Pt = 2000 × 180 = 360 000 J" },
      { text: "Calculate the charge that flows through the kettle.", marks: 2, answer: "Q = E ÷ V = 360 000 ÷ 230 = 1570 C (3 s.f.)" },
    ],
  },
  { id: "e7", subject: "physics", topic: "electricity", diff: "hard", marks: 3, text: "A current of 0.25 A flows through a 40 Ω resistor for 2 minutes. Calculate the energy transferred.", answer: "P = I²R = 0.25² × 40 = 2.5 W, so E = 2.5 × 120 = 300 J" },

  // ───────────── physics · waves ─────────────
  { id: "w1", subject: "physics", topic: "waves", diff: "easy", marks: 1, text: "Name the type of electromagnetic wave used by most TV remote controls.", answer: "infrared" },
  { id: "w2", subject: "physics", topic: "waves", diff: "easy", marks: 2, text: "A wave has a frequency of 50 Hz and a wavelength of 6.0 m. Calculate its speed.", answer: "v = fλ = 50 × 6.0 = 300 m/s" },
  { id: "w3", subject: "physics", topic: "waves", diff: "medium", marks: 3, text: "Describe the difference between transverse and longitudinal waves. Give one example of each.", answer: "transverse: oscillations at right angles to the direction of energy transfer (e.g. light, ripples on water). longitudinal: oscillations parallel to it (e.g. sound)" },
  { id: "w4", subject: "physics", topic: "waves", diff: "medium", marks: 3, text: "A student claps in front of a wall and hears the echo 0.50 s later. Sound travels at 340 m/s. How far away is the wall?", answer: "340 × 0.50 = 170 m there and back, so the wall is 85 m away" },
  {
    id: "w5", subject: "physics", topic: "waves", diff: "hard", marks: 5,
    text: "Light travels from air into glass of refractive index 1.5. It meets the surface at 40° to the normal.",
    parts: [
      { text: "Calculate the angle of refraction.", marks: 3, answer: "sin r = sin 40° ÷ 1.5 = 0.429, so r = 25.4°" },
      { text: "Calculate the critical angle for this glass.", marks: 2, answer: "sin c = 1 ÷ 1.5, so c = 41.8°" },
    ],
  },

  // ───────────── physics · energy ─────────────
  { id: "k1", subject: "physics", topic: "energy", diff: "easy", marks: 2, text: "Calculate the kinetic energy of a 0.20 kg ball moving at 10 m/s.", answer: "½ × 0.20 × 10² = 10 J" },
  { id: "k2", subject: "physics", topic: "energy", diff: "easy", marks: 2, text: "A 50 kg climber goes up 12 m. Calculate the gain in gravitational potential energy (g = 9.8 N/kg).", answer: "mgh = 50 × 9.8 × 12 = 5880 J" },
  { id: "k3", subject: "physics", topic: "energy", diff: "medium", marks: 2, text: "A 2.0 kg aluminium block is heated from 20 °C to 45 °C. Its specific heat capacity is 900 J/kg °C. Calculate the energy supplied.", answer: "mcΔθ = 2.0 × 900 × 25 = 45 000 J" },
  { id: "k4", subject: "physics", topic: "energy", diff: "medium", marks: 3, text: "Describe two ways to reduce unwanted energy transfer from a house, and explain how one of them works.", answer: "any two of: loft insulation, cavity wall insulation, double glazing, draught excluders. e.g. loft insulation traps air, a poor conductor, so less energy is transferred by conduction" },
  { id: "k5", subject: "physics", topic: "energy", diff: "hard", marks: 3, text: "A 0.50 kg ball is thrown straight up at 12 m/s. Ignoring air resistance, calculate the maximum height it reaches (g = 9.8 N/kg).", answer: "½mv² = mgh, so h = 12² ÷ (2 × 9.8) = 7.3 m" },
  {
    id: "k6", subject: "physics", topic: "energy", diff: "hard", marks: 5,
    text: "An electric motor lifts a 40 kg load through 5.0 m in 8.0 s. The motor's input power is 400 W. (g = 9.8 N/kg)",
    parts: [
      { text: "Calculate the useful energy transferred to the load.", marks: 2, answer: "mgh = 40 × 9.8 × 5.0 = 1960 J" },
      { text: "Calculate the energy supplied to the motor.", marks: 1, answer: "E = Pt = 400 × 8.0 = 3200 J" },
      { text: "Calculate the efficiency of the motor.", marks: 2, answer: "1960 ÷ 3200 = 0.61 (61%)" },
    ],
  },
];

/** Small seeded RNG for the demo (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Vibe = "chill" | "balanced" | "sweaty";
export const DIFFS: Diff[] = ["easy", "medium", "hard"];
export const VIBES: Record<Vibe, Record<Diff, number>> = {
  chill: { easy: 0.5, medium: 0.35, hard: 0.15 },
  balanced: { easy: 0.3, medium: 0.4, hard: 0.3 },
  sweaty: { easy: 0.15, medium: 0.35, hard: 0.5 },
};

export type PickOpts = { subject: Subject; topics: string[]; marks: number; vibe: Vibe; seed: number };

export type Shortfall =
  /** The chosen topics don't hold enough marks in total. */
  | { kind: "pool"; missing: number; available: number }
  /** Enough marks exist, but no combination found lands exactly on the total without going over. */
  | { kind: "fit"; missing: number };

export type DemoPaper = {
  questions: DemoQ[];
  total: number;
  target: number;
  /** Marks available across the chosen topics. */
  available: number;
  /** Marks per difficulty that the vibe asked for (sums to target). */
  requested: Record<Diff, number>;
  /** Marks per difficulty actually on the paper (sums to total). */
  achieved: Record<Diff, number>;
  shortfall: Shortfall | null;
};

const sumMarks = (qs: DemoQ[]) => qs.reduce((s, q) => s + q.marks, 0);

/** Split a mark total into easy/medium/hard budgets for a vibe. Always sums to `marks`. */
export function vibeBudget(marks: number, vibe: Vibe): Record<Diff, number> {
  const mix = VIBES[vibe];
  const easy = Math.round(marks * mix.easy);
  const medium = Math.round(marks * mix.medium);
  return { easy, medium, hard: Math.max(0, marks - easy - medium) };
}

/**
 * Demo-only picker. Shuffles the pool with a seed, greedily fills each difficulty's
 * mark budget, tops up with anything that still fits, then tries one-for-one swaps
 * to land closer to the total. It never goes over the total, never repeats a
 * question and never invents one; if it can't hit the total it says why.
 */
export function pickDemoPaper(opts: PickOpts): DemoPaper {
  const target = Math.max(0, Math.floor(opts.marks));
  const r = rng(opts.seed);
  const pool = DEMO_BANK.filter((q) => q.subject === opts.subject && opts.topics.includes(q.topic))
    .map((q) => ({ q, k: r() }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.q);
  const available = sumMarks(pool);
  const requested = vibeBudget(target, opts.vibe);

  const budget = { ...requested };
  const picked = new Set<DemoQ>();
  let total = 0;
  const fits = (q: DemoQ) => !picked.has(q) && total + q.marks <= target;

  // 1. fill each difficulty's budget, hardest first (they're the bulkiest)
  for (const d of ["hard", "medium", "easy"] as const) {
    for (const q of pool) {
      if (q.diff === d && q.marks <= budget[d] && fits(q)) {
        picked.add(q);
        budget[d] -= q.marks;
        total += q.marks;
      }
    }
  }
  // 2. top up with anything that still fits
  for (const q of pool) {
    if (fits(q)) {
      picked.add(q);
      total += q.marks;
    }
  }
  // 3. close the gap with swaps: trade one picked question for a bigger unpicked one
  for (let guard = 0; total < target && guard < 20; guard++) {
    const gap = target - total;
    let best: { out: DemoQ; inn: DemoQ; gain: number } | null = null;
    for (const out of picked) {
      for (const inn of pool) {
        if (picked.has(inn)) continue;
        const gain = inn.marks - out.marks;
        if (gain > 0 && gain <= gap && (!best || gain > best.gain)) best = { out, inn, gain };
      }
    }
    if (!best) break;
    picked.delete(best.out);
    picked.add(best.inn);
    total += best.gain;
  }
  // 4. still short? an exact subset-sum over the pool finds the closest total that
  //    doesn't go over, preferring questions already picked so the vibe survives.
  //    After this, "can't hit it exactly" is a true statement, not a heuristic's guess.
  if (total < target) {
    const items = [...pool.filter((q) => picked.has(q)), ...pool.filter((q) => !picked.has(q))];
    const via: (number | undefined)[] = new Array(target + 1);
    const reach = new Array<boolean>(target + 1).fill(false);
    reach[0] = true;
    items.forEach((q, i) => {
      for (let s = target; s >= q.marks; s--) {
        if (!reach[s] && reach[s - q.marks]) {
          reach[s] = true;
          via[s] = i;
        }
      }
    });
    let best = target;
    while (!reach[best]) best--;
    if (best > total) {
      picked.clear();
      for (let s = best; s > 0; s -= items[via[s]!]!.marks) picked.add(items[via[s]!]!);
      total = best;
    }
  }

  const order: Record<Diff, number> = { easy: 0, medium: 1, hard: 2 };
  const questions = [...picked].sort((a, b) => order[a.diff] - order[b.diff] || pool.indexOf(a) - pool.indexOf(b));
  const achieved: Record<Diff, number> = { easy: 0, medium: 0, hard: 0 };
  for (const q of questions) achieved[q.diff] += q.marks;

  let shortfall: Shortfall | null = null;
  if (total < target) {
    shortfall = available < target ? { kind: "pool", missing: target - total, available } : { kind: "fit", missing: target - total };
  }
  return { questions, total, target, available, requested, achieved, shortfall };
}

/** Rough exam timing: about 1.2 minutes a mark, rounded up to the next 5 minutes. */
export function paperMinutes(marks: number) {
  return Math.max(5, Math.ceil((marks * 1.2) / 5) * 5);
}
