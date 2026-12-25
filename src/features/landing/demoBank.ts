/**
 * A tiny bank of ORIGINAL sample questions for the landing-page demo only.
 * They were written for PapaWiz and are not taken from any exam board's papers.
 * The real product draws from the verified question bank (see docs/database.md).
 */
export type Diff = "easy" | "medium" | "hard";
export type DemoQ = { id: string; subject: "maths" | "physics"; topic: string; marks: number; diff: Diff; text: string };

export const DEMO_TOPICS: Record<DemoQ["subject"], string[]> = {
  maths: ["algebra", "geometry", "probability", "number"],
  physics: ["forces", "electricity", "waves", "energy"],
};

export const DEMO_BANK: DemoQ[] = [
  // maths · algebra
  { id: "a1", subject: "maths", topic: "algebra", marks: 2, diff: "easy", text: "Solve 4x + 9 = 37." },
  { id: "a2", subject: "maths", topic: "algebra", marks: 3, diff: "medium", text: "Expand and simplify (2x − 3)(x + 5)." },
  { id: "a3", subject: "maths", topic: "algebra", marks: 4, diff: "medium", text: "Make t the subject of v = u + at, then find t when v = 26, u = 2 and a = 4." },
  { id: "a4", subject: "maths", topic: "algebra", marks: 5, diff: "hard", text: "Solve the simultaneous equations 3x + 2y = 16 and x² + y = 14." },
  { id: "a5", subject: "maths", topic: "algebra", marks: 3, diff: "easy", text: "Factorise fully 6x² − 15x." },
  { id: "a6", subject: "maths", topic: "algebra", marks: 6, diff: "hard", text: "Show that (n + 3)² − (n − 1)² is always a multiple of 8 for any integer n." },
  // maths · geometry
  { id: "g1", subject: "maths", topic: "geometry", marks: 2, diff: "easy", text: "Find the size of each interior angle of a regular hexagon." },
  { id: "g2", subject: "maths", topic: "geometry", marks: 3, diff: "medium", text: "A cylinder has radius 4 cm and height 9 cm. Find its volume in terms of π." },
  { id: "g3", subject: "maths", topic: "geometry", marks: 4, diff: "medium", text: "A ladder 6.5 m long leans against a wall with its foot 2.5 m from the wall. How high up the wall does it reach?" },
  { id: "g4", subject: "maths", topic: "geometry", marks: 5, diff: "hard", text: "In triangle PQR, PQ = 8 cm, QR = 11 cm and angle PQR = 52°. Calculate PR, correct to 3 s.f." },
  { id: "g5", subject: "maths", topic: "geometry", marks: 3, diff: "easy", text: "Find the area of a trapezium with parallel sides 7 cm and 13 cm, 5 cm apart." },
  // maths · probability
  { id: "p1", subject: "maths", topic: "probability", marks: 1, diff: "easy", text: "A fair dice is rolled. Write down the probability of rolling a prime number." },
  { id: "p2", subject: "maths", topic: "probability", marks: 3, diff: "medium", text: "A bag has 5 red and 3 blue counters. Two are taken without replacement. Find P(both red)." },
  { id: "p3", subject: "maths", topic: "probability", marks: 4, diff: "hard", text: "P(A) = 0.4, P(B) = 0.5 and P(A ∪ B) = 0.7. Are A and B independent? Show your working." },
  { id: "p4", subject: "maths", topic: "probability", marks: 2, diff: "easy", text: "A spinner lands on green with probability 0.35. It is spun 200 times. Estimate how many greens." },
  // maths · number
  { id: "n1", subject: "maths", topic: "number", marks: 2, diff: "easy", text: "Write 360 as a product of its prime factors." },
  { id: "n2", subject: "maths", topic: "number", marks: 3, diff: "medium", text: "Increase £480 by 15%, then decrease the result by 15%. Explain why you don't get £480." },
  { id: "n3", subject: "maths", topic: "number", marks: 4, diff: "hard", text: "Write 0.4̅7̅ (0.474747…) as a fraction in its simplest form." },
  { id: "n4", subject: "maths", topic: "number", marks: 2, diff: "medium", text: "Work out (3.2 × 10⁵) × (4 × 10⁻²), giving your answer in standard form." },
  // physics · forces
  { id: "f1", subject: "physics", topic: "forces", marks: 2, diff: "easy", text: "A 3 kg box accelerates at 4 m/s². Calculate the resultant force on it." },
  { id: "f2", subject: "physics", topic: "forces", marks: 3, diff: "medium", text: "A cyclist travels 1.8 km in 6 minutes. Calculate the average speed in m/s." },
  { id: "f3", subject: "physics", topic: "forces", marks: 5, diff: "hard", text: "A car of mass 1200 kg brakes from 20 m/s to rest in 40 m. Find the average braking force." },
  { id: "f4", subject: "physics", topic: "forces", marks: 2, diff: "easy", text: "State Newton's third law of motion." },
  // physics · electricity
  { id: "e1", subject: "physics", topic: "electricity", marks: 2, diff: "easy", text: "A 12 V supply drives 0.5 A through a resistor. Calculate the resistance." },
  { id: "e2", subject: "physics", topic: "electricity", marks: 3, diff: "medium", text: "Two resistors of 6 Ω and 3 Ω are connected in parallel. Find the combined resistance." },
  { id: "e3", subject: "physics", topic: "electricity", marks: 4, diff: "hard", text: "A 2 kW kettle runs for 3 minutes. Calculate the energy transferred and the charge that flows from a 230 V supply." },
  { id: "e4", subject: "physics", topic: "electricity", marks: 1, diff: "easy", text: "Name the unit of electric charge." },
  // physics · waves
  { id: "w1", subject: "physics", topic: "waves", marks: 2, diff: "easy", text: "A wave has frequency 50 Hz and wavelength 6 m. Calculate its speed." },
  { id: "w2", subject: "physics", topic: "waves", marks: 3, diff: "medium", text: "Explain the difference between transverse and longitudinal waves, with one example of each." },
  { id: "w3", subject: "physics", topic: "waves", marks: 4, diff: "hard", text: "Light enters glass (n = 1.5) at 40° to the normal. Calculate the angle of refraction." },
  // physics · energy
  { id: "k1", subject: "physics", topic: "energy", marks: 2, diff: "easy", text: "Calculate the kinetic energy of a 0.2 kg ball moving at 10 m/s." },
  { id: "k2", subject: "physics", topic: "energy", marks: 3, diff: "medium", text: "A 50 kg climber goes up 12 m. Calculate the gain in gravitational potential energy (g = 9.8 N/kg)." },
  { id: "k3", subject: "physics", topic: "energy", marks: 5, diff: "hard", text: "A motor lifts a 40 kg load 5 m in 8 s using 400 W of electrical power. Calculate its efficiency." },
  { id: "k4", subject: "physics", topic: "energy", marks: 3, diff: "medium", text: "Describe two ways to reduce unwanted energy transfer from a house." },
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

/** The same three choices as the real paper maker (MIX_PRESETS in features/generator/request.ts). */
export type Level = "chill" | "balanced" | "sweaty";
export const LEVELS: Record<Level, { emoji: string; sub: string; mix: Record<Diff, number> }> = {
  chill: { emoji: "😌", sub: "half the marks are easy", mix: { easy: 0.5, medium: 0.35, hard: 0.15 } },
  balanced: { emoji: "⚖️", sub: "some of everything", mix: { easy: 0.3, medium: 0.4, hard: 0.3 } },
  sweaty: { emoji: "🥵", sub: "half the marks are hard", mix: { easy: 0.15, medium: 0.35, hard: 0.5 } },
};

/**
 * Demo-only picker: shuffles with a seed, then greedily fills each difficulty's
 * mark budget without ever going over the total. Never invents questions.
 */
export function pickDemoPaper(opts: { subject: DemoQ["subject"]; topics: string[]; marks: number; level: Level; seed: number }) {
  const r = rng(opts.seed);
  const pool = DEMO_BANK.filter((q) => q.subject === opts.subject && opts.topics.includes(q.topic))
    .map((q) => ({ q, k: r() }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.q);
  const { mix } = LEVELS[opts.level];
  const budget: Record<Diff, number> = {
    easy: Math.round(opts.marks * mix.easy),
    medium: Math.round(opts.marks * mix.medium),
    hard: 0,
  };
  budget.hard = opts.marks - budget.easy - budget.medium;
  const picked: DemoQ[] = [];
  let total = 0;
  for (const d of ["hard", "medium", "easy"] as Diff[]) {
    for (const q of pool) {
      if (q.diff !== d || picked.includes(q)) continue;
      if (q.marks <= budget[d] && total + q.marks <= opts.marks) {
        picked.push(q);
        budget[d] -= q.marks;
        total += q.marks;
      }
    }
  }
  // top up with anything that still fits
  for (const q of pool) {
    if (!picked.includes(q) && total + q.marks <= opts.marks) {
      picked.push(q);
      total += q.marks;
    }
  }
  const order: Record<Diff, number> = { easy: 0, medium: 1, hard: 2 };
  picked.sort((a, b) => order[a.diff] - order[b.diff]);
  return { questions: picked, total };
}
