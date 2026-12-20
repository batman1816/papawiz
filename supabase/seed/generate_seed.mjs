#!/usr/bin/env node
// Deterministic generator for supabase/seed/seed.sql.
//   node supabase/seed/generate_seed.mjs   (rewrites seed.sql next to this file)
//
// Every question below is ORIGINAL sample content generated from templates written for
// testing. Nothing is copied from real past papers. Board names carry "(sample)"; syllabus
// codes, sessions and file names only imitate the usual shape so the data looks realistic.
// The same script always produces the same file (seeded PRNG + name-based UUIDs).

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'seed.sql');

// ---------------------------------------------------------------- utilities

const uuid = (key) => {
  const h = createHash('sha1').update(`papawiz-seed:${key}`).digest('hex');
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261219);
const int = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const gcd = (a, b) => (b === 0 ? Math.abs(a) : gcd(b, a % b));
const lcm = (a, b) => Math.abs(a * b) / gcd(a, b);
const sig3 = (x) => {
  const s = x.toPrecision(3);
  return s.includes('e') ? String(Number(s)) : s;
};
const dp = (x, n) => x.toFixed(n);
const frac = (n, d) => {
  const g = gcd(n, d);
  return d / g === 1 ? `${n / g}` : `\\frac{${n / g}}{${d / g}}`;
};

const q = (s) => (s === null || s === undefined ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
const j = (o) => (o === null || o === undefined ? 'null' : `${q(JSON.stringify(o))}::jsonb`);
const n = (x) => (x === null || x === undefined ? 'null' : String(x));
const b = (x) => (x ? 'true' : 'false');

// ---------------------------------------------------------------- content format (docs §5)

const t = (text) => ({ type: 'text', text });
const m = (tex) => ({ type: 'math', tex });
const para = (...inlines) => ({ type: 'paragraph', inlines: inlines.map((x) => (typeof x === 'string' ? t(x) : x)) });
const mathBlock = (tex) => ({ type: 'math_block', tex });
const lines = (k) => ({ type: 'answer_space', kind: 'lines', lines: k });
const doc = (...blocks) => ({ v: 1, blocks });
const table = (header, rows) => ({
  type: 'table',
  header: [header],
  rows: rows.map((r) => r.map((c) => [String(c)])),
});
const options = (items) => ({
  type: 'options',
  items: items.map((it, i) => ({ label: 'ABCD'[i], blocks: [para(typeof it === 'string' ? m(it) : it)] })),
});

// polynomial in x from [coef, power] pairs, e.g. [[1,2],[5,1],[-6,0]] -> x^2 + 5x - 6
function poly(terms, v = 'x') {
  let s = '';
  for (const [c, p] of terms) {
    if (c === 0) continue;
    const abs = Math.abs(c);
    const coef = p === 0 ? `${abs}` : abs === 1 ? '' : `${abs}`;
    const body = p === 0 ? coef : p === 1 ? `${coef}${v}` : `${coef}${v}^${p}`;
    if (s === '') s = c < 0 ? `-${body}` : body;
    else s += c < 0 ? ` - ${body}` : ` + ${body}`;
  }
  return s || '0';
}
const lin = (a, bb, v = 'x') => poly([[a, 1], [bb, 0]], v); // ax + b
const bracket = (r) => (r >= 0 ? `(x + ${r})` : `(x - ${-r})`);

// part helper: leaf part
const leaf = (label, blocks, marks, type, answer, points, extra = {}) => ({
  label, blocks, marks, type, answer, points, ...extra,
});
const container = (label, blocks, children, extra = {}) => ({ label, blocks, children, ...extra });
// answers: kind in final_value | expression | mcq_key | model_answer
const ans = (kind, tex, valueText) => ({ kind, tex, valueText: valueText ?? tex });

// ---------------------------------------------------------------- question templates
// Each returns { stem: blocks|null, parts: [...], type: primary type slug, asset?: {...} }.
// diff: 'easy' | 'medium' | 'hard'. Templates only produce values whose answers are exact.

const T = {};

// ---- Mathematics

T.primeFactor = (diff) => {
  const a = int(1, 4), c = int(1, 2), p = pick([5, 7, 11]);
  const N = 2 ** a * 3 ** c * p;
  const parts = [
    leaf('a', [para('Write ', m(String(N)), ' as a product of its prime factors.'), lines(2)], 2, 'short_answer',
      ans('expression', `${a > 1 ? `2^{${a}}` : '2'} \\times ${c > 1 ? `3^{${c}}` : '3'} \\times ${p}`),
      [['M1', 'Correct factor tree or repeated division'], ['A1', 'Correct product of primes in any order']]),
  ];
  if (diff !== 'easy') {
    let k = p;
    if (a % 2 === 1) k *= 2;
    if (c % 2 === 1) k *= 3;
    parts.push(leaf('b', [para('Find the smallest positive integer ', m('k'), ' such that ', m(`${N}k`), ' is a square number.'), lines(2)],
      2, 'short_answer', ans('final_value', `k = ${k}`),
      [['M1', 'Identifies primes with odd powers'], ['A1', `k = ${k}`]]));
  }
  return { stem: null, parts, type: 'short_answer' };
};

T.hcfLcm = (diff) => {
  const [x, y] = pick([[12, 18], [24, 36], [28, 42], [15, 20], [16, 40], [18, 30], [20, 32], [36, 54]]);
  const parts = [
    leaf('a', [para('Find the highest common factor (HCF) of ', m(String(x)), ' and ', m(String(y)), '.'), lines(1)], 2, 'short_answer',
      ans('final_value', String(gcd(x, y))), [['M1', 'Lists factors or uses prime factors'], ['A1', String(gcd(x, y))]]),
    leaf('b', [para('Find the lowest common multiple (LCM) of ', m(String(x)), ' and ', m(String(y)), '.'), lines(1)], 2, 'short_answer',
      ans('final_value', String(lcm(x, y))), [['M1', 'Lists multiples or uses prime factors'], ['A1', String(lcm(x, y))]]),
  ];
  if (diff === 'hard') {
    const L = lcm(x, y);
    const hh = 9 + Math.floor(L / 60), mm = L % 60;
    const time = `${hh}:${String(mm).padStart(2, '0')}`;
    parts.push(leaf('c', [para(`Two lights flash together at 9:00. One flashes every ${x} minutes and the other every ${y} minutes. Find the next time they flash together.`), lines(2)],
      2, 'structured', ans('final_value', time), [['M1', `Uses LCM = ${L}`], ['A1', time]], { selectableAlone: true }));
  }
  return { stem: null, parts, type: diff === 'hard' ? 'structured' : 'short_answer' };
};

T.percent = (diff) => {
  const price = int(4, 20) * 20, r = pick([10, 15, 20, 25, 30]);
  const newP = (price * (100 + r)) / 100;
  const parts = [
    leaf('a', [para(`A bicycle costs $${price}. The price increases by ${r}%. Calculate the new price.`), lines(2)], 2, 'calculation',
      ans('final_value', `\\$${dp(newP, 2)}`, `$${dp(newP, 2)}`), [['M1', `${price} \\times ${(100 + r) / 100}`], ['A1', dp(newP, 2)]]),
  ];
  if (diff !== 'easy') {
    const orig = int(5, 30) * 20, s = pick([10, 20, 25, 40]);
    const sale = (orig * (100 - s)) / 100;
    parts.push(leaf('b', [para(`In a sale, all prices are reduced by ${s}%. A jacket costs $${dp(sale, 2)} in the sale. Calculate its price before the sale.`), lines(3)],
      3, 'calculation', ans('final_value', `\\$${dp(orig, 2)}`, `$${dp(orig, 2)}`),
      [['M2', `${dp(sale, 2)} \\div ${(100 - s) / 100}`], ['A1', dp(orig, 2)]], { selectableAlone: true }));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.ratio = (diff) => {
  const a = int(1, 4), c = int(2, 5), unit = int(3, 12) * 5;
  const total = (a + c) * unit;
  const parts = [
    leaf('a', [para(`Ana and Ben share $${total} in the ratio `, m(`${a} : ${c}`), '. Calculate the amount Ben receives.'), lines(2)], 2, 'calculation',
      ans('final_value', `\\$${c * unit}`, `$${c * unit}`), [['M1', `${total} \\div ${a + c}`], ['A1', String(c * unit)]]),
  ];
  if (diff !== 'easy') {
    const flour = int(2, 5) * 50, people = 4, want = pick([6, 10, 12]);
    parts.push(leaf('b', [para(`A recipe for ${people} people uses ${flour} g of flour. How much flour is needed for ${want} people?`), lines(2)], 2, 'calculation',
      ans('final_value', `${(flour * want) / people}\\text{ g}`, `${(flour * want) / people} g`), [['M1', `${flour} \\div ${people} \\times ${want}`], ['A1', String((flour * want) / people)]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.expandFactor = (diff) => {
  const p = int(1, 6), r = -int(1, 5);
  const expanded = poly([[1, 2], [p + r, 1], [p * r, 0]]);
  const r1 = int(1, 6), r2 = -int(1, 6);
  const quad = poly([[1, 2], [r1 + r2, 1], [r1 * r2, 0]]);
  const cf = pick([3, 4, 5, 6]), d = int(2, 7);
  const parts = [
    leaf('a', [para('Expand and simplify ', m(`${bracket(p)}${bracket(r)}`), '.'), lines(2)], 2, 'short_answer',
      ans('expression', expanded), [['M1', 'Three of four terms correct'], ['A1', expanded]]),
    container('b', [para('Factorise completely.')], [
      leaf('i', [para(m(`${cf}x + ${cf * d}`)), lines(1)], 1, 'short_answer', ans('expression', `${cf}(x + ${d})`), [['B1', `${cf}(x + ${d})`]]),
      diff === 'easy'
        ? leaf('ii', [para(m(`${cf}x^2 - ${cf * d}x`)), lines(1)], 2, 'short_answer', ans('expression', `${cf}x(x - ${d})`),
          [['B2', `${cf}x(x - ${d})`], ['B1', 'Partial factorisation']])
        : leaf('ii', [para(m(quad)), lines(2)], 2, 'short_answer', ans('expression', `${bracket(r1)}${bracket(r2)}`),
          [['B2', `${bracket(r1)}${bracket(r2)}`], ['B1', 'Brackets giving two correct terms']]),
    ]),
  ];
  return { stem: null, parts, type: 'short_answer' };
};

T.indices = (diff) => {
  const a = int(2, 6), c = int(2, 6);
  if (diff === 'easy') {
    const opts = shuffle([`x^{${a + c}}`, `x^{${a * c}}`, `2x^{${a + c}}`, `x^{${Math.abs(a - c) || 1}}`].filter((v, i, s) => s.indexOf(v) === i));
    while (opts.length < 4) opts.push(`x^{${a + c + opts.length}}`);
    const key = 'ABCD'[opts.indexOf(`x^{${a + c}}`)];
    return {
      stem: null,
      type: 'multiple_choice',
      parts: [leaf('a', [para('Which expression is equal to ', m(`x^{${a}} \\times x^{${c}}`), '?'), options(opts)], 1, 'multiple_choice',
        ans('mcq_key', key, key), [['B1', key]])],
    };
  }
  const k = int(2, 3), pp = pick([2, 3]), nn = int(2, 5);
  const parts = [
    leaf('a', [para('Simplify ', m(`x^{${a}} \\times x^{${c}}`), '.'), lines(1)], 1, 'short_answer', ans('expression', `x^{${a + c}}`), [['B1', `x^{${a + c}}`]]),
    leaf('b', [para('Simplify ', m(`(2x^{3})^{${k}}`), '.'), lines(1)], 2, 'short_answer', ans('expression', `${2 ** k}x^{${3 * k}}`),
      [['B2', `${2 ** k}x^{${3 * k}}`], ['B1', 'One part correct']]),
  ];
  if (diff === 'hard') {
    parts.push(leaf('c', [para('Find the value of ', m('n'), ' when ', m(`${2 ** pp}^{n} = 2^{${pp * nn}}`), '.'), lines(2)], 2, 'short_answer',
      ans('final_value', `n = ${nn}`), [['M1', `Writes ${2 ** pp} as 2^{${pp}}`], ['A1', String(nn)]]));
  }
  return { stem: null, parts, type: 'short_answer' };
};

T.linear = (diff) => {
  const x = int(-4, 9), a = int(3, 9), c = int(1, a - 1), bb = int(-10, 10);
  const d = a * x + bb - c * x;
  const parts = [
    leaf('a', [para('Solve ', m(`${lin(a, bb)} = ${lin(c, d)}`), '.'), lines(3)], 3, 'short_answer', ans('final_value', `x = ${x}`),
      [['M1', 'Collects x terms'], ['M1', 'Collects number terms'], ['A1', `x = ${x}`]]),
  ];
  if (diff !== 'easy') {
    const k = int(2, 6), f = int(2, 5), e = int(1, 9), y = f * k - e;
    parts.push(leaf('b', [para('Solve ', m(`\\frac{y + ${e}}{${f}} = ${k}`), '.'), lines(2)],
      2, 'short_answer', ans('final_value', `y = ${y}`),
      [['M1', `Multiplies both sides by ${f}`], ['A1', `y = ${y}`]]));
  }
  return { stem: null, parts, type: 'short_answer' };
};

T.quadratic = (diff) => {
  const r1 = int(1, 7), r2 = -int(1, 7);
  const qx = poly([[1, 2], [r1 + r2, 1], [r1 * r2, 0]]);
  const parts = [
    leaf('a', [para('Factorise ', m(qx), '.'), lines(2)], 2, 'short_answer', ans('expression', `${bracket(r1)}${bracket(r2)}`),
      [['B2', 'Correct factorisation'], ['B1', 'Two brackets with correct x terms']], { extraTopic: 'expandFactor' }),
    leaf('b', [para('Hence solve ', m(`${qx} = 0`), '.'), lines(1)], 1, 'short_answer',
      ans('final_value', `x = ${-r1} \\text{ or } x = ${-r2}`, `x = ${-r1} or x = ${-r2}`), [['B1', 'Both solutions (FT their factors)']]),
  ];
  if (diff === 'hard') {
    let A = 2, B, C, D;
    do { B = int(-9, 9); C = int(-9, 9); D = B * B - 4 * A * C; } while (D <= 0 || Number.isInteger(Math.sqrt(D)) || B === 0 || C === 0);
    const s1 = (-B + Math.sqrt(D)) / (2 * A), s2 = (-B - Math.sqrt(D)) / (2 * A);
    parts.push(leaf('c', [para('Solve ', m(`${poly([[A, 2], [B, 1], [C, 0]])} = 0`), '. Give your answers correct to 2 decimal places.'), lines(4)], 4, 'calculation',
      ans('final_value', `x = ${dp(s1, 2)} \\text{ or } x = ${dp(s2, 2)}`, `x = ${dp(s1, 2)} or x = ${dp(s2, 2)}`),
      [['B1', `Discriminant ${D}`], ['M1', 'Correct substitution into the quadratic formula'], ['A1', dp(s1, 2)], ['A1', dp(s2, 2)]]));
  }
  return { stem: null, parts, type: diff === 'hard' ? 'structured' : 'short_answer' };
};

T.simultaneous = (diff) => {
  const x = int(-3, 7), y = int(-3, 7);
  let a1, b1, a2, b2;
  do { a1 = int(1, 5); b1 = int(1, 5); a2 = int(1, 5); b2 = -int(1, 4); } while (a1 * b2 - a2 * b1 === 0);
  const c1 = a1 * x + b1 * y, c2 = a2 * x + b2 * y;
  const eq = (a, bb, c) => `${poly([[a, 1]], 'x')}${bb < 0 ? ` - ${Math.abs(bb) === 1 ? '' : Math.abs(bb)}y` : ` + ${bb === 1 ? '' : bb}y`} = ${c}`;
  return {
    stem: [para('Solve the simultaneous equations. You must show all your working.'), mathBlock(`\\begin{aligned} ${eq(a1, b1, c1)} \\\\ ${eq(a2, b2, c2)} \\end{aligned}`)],
    type: 'structured',
    parts: [leaf('a', [para('Find the values of ', m('x'), ' and ', m('y'), '.'), lines(5)], diff === 'easy' ? 3 : 4, 'structured',
      ans('final_value', `x = ${x},\\ y = ${y}`, `x = ${x}, y = ${y}`),
      diff === 'easy'
        ? [['M1', 'Eliminates one variable'], ['A1', `x = ${x}`], ['A1', `y = ${y}`]]
        : [['M1', 'Correct method to eliminate one variable'], ['A1', 'First value correct'], ['M1', 'Substitutes to find the second'], ['A1', 'Second value correct']])],
  };
};

T.sequence = (diff) => {
  const a = int(-5, 12), d = int(2, 7);
  const terms = [0, 1, 2, 3].map((k) => a + k * d);
  const nth = poly([[d, 1], [a - d, 0]], 'n');
  const parts = [
    leaf('a', [para('Here are the first four terms of a sequence: ', m(terms.join(',\\ ')), '. Write down the next term.'), lines(1)], 1, 'short_answer',
      ans('final_value', String(a + 4 * d)), [['B1', String(a + 4 * d)]]),
    leaf('b', [para('Find an expression for the ', m('n'), 'th term of the sequence.'), lines(2)], 2, 'short_answer', ans('expression', nth),
      [['B2', nth], ['B1', `${d}n + k`]]),
  ];
  if (diff === 'hard') {
    const k = int(15, 40), V = a + (k - 1) * d;
    parts.push(leaf('c', [para('Which term of the sequence is equal to ', m(String(V)), '?'), lines(2)], 2, 'short_answer', ans('final_value', `n = ${k}`),
      [['M1', `${nth} = ${V}`], ['A1', String(k)]]));
  }
  return { stem: null, parts, type: 'short_answer' };
};

T.polygonAngles = (diff) => {
  const nn = pick([5, 6, 8, 9, 10, 12]);
  const parts = [
    leaf('a', [para(`Calculate the size of one exterior angle of a regular polygon with ${nn} sides.`), lines(2)], 2, 'calculation',
      ans('final_value', `${360 / nn}^\\circ`, `${360 / nn} degrees`), [['M1', `360 \\div ${nn}`], ['A1', String(360 / nn)]]),
    leaf('b', [para('Calculate the size of one interior angle of this polygon.'), lines(1)], 1, 'calculation',
      ans('final_value', `${180 - 360 / nn}^\\circ`, `${180 - 360 / nn} degrees`), [['B1', `${180 - 360 / nn} (FT 180 - their (a))`]]),
  ];
  if (diff === 'hard') {
    const n2 = pick([15, 18, 20, 24, 30, 36].filter((v) => v !== nn));
    parts.push(leaf('c', [para(`Each interior angle of a different regular polygon is ${180 - 360 / n2}°. Find the number of sides of this polygon.`), lines(3)], 3, 'calculation',
      ans('final_value', String(n2)), [['M1', `Exterior angle = ${360 / n2}`], ['M1', `360 \\div ${360 / n2}`], ['A1', String(n2)]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.circle = (diff) => {
  const r = int(3, 15);
  const parts = [
    leaf('a', [para(`A circle has radius ${r} cm. Calculate its area. Give your answer correct to 3 significant figures.`), lines(2)], 2, 'calculation',
      ans('final_value', `${sig3(Math.PI * r * r)}\\text{ cm}^2`, `${sig3(Math.PI * r * r)} cm^2`), [['M1', `\\pi \\times ${r}^2`], ['A1', sig3(Math.PI * r * r)]]),
    leaf('b', [para('Calculate the circumference of the circle.'), lines(2)], 2, 'calculation',
      ans('final_value', `${sig3(2 * Math.PI * r)}\\text{ cm}`, `${sig3(2 * Math.PI * r)} cm`), [['M1', `2 \\times \\pi \\times ${r}`], ['A1', sig3(2 * Math.PI * r)]]),
  ];
  if (diff === 'hard') {
    const per = Math.PI * r + 2 * r;
    parts.push(leaf('c', [para('The circle is cut in half along a diameter. Calculate the perimeter of one semicircle.'), lines(3)], 3, 'calculation',
      ans('final_value', `${sig3(per)}\\text{ cm}`, `${sig3(per)} cm`), [['M1', 'Half the circumference'], ['M1', `Adds the diameter ${2 * r}`], ['A1', sig3(per)]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.cylinder = (diff) => {
  const r = int(2, 9), h = int(5, 20);
  const V = Math.PI * r * r * h, S = 2 * Math.PI * r * r + 2 * Math.PI * r * h;
  const parts = [
    leaf('a', [para('Calculate the volume of the cylinder. Give your answer correct to 3 significant figures.'), lines(2)], 2, 'calculation',
      ans('final_value', `${sig3(V)}\\text{ cm}^3`, `${sig3(V)} cm^3`), [['M1', `\\pi \\times ${r}^2 \\times ${h}`], ['A1', sig3(V)]]),
  ];
  if (diff !== 'easy') {
    parts.push(leaf('b', [para('Calculate the total surface area of the cylinder.'), lines(3)], 3, 'calculation',
      ans('final_value', `${sig3(S)}\\text{ cm}^2`, `${sig3(S)} cm^2`), [['M1', 'Area of the two circles'], ['M1', 'Curved surface area'], ['A1', sig3(S)]]));
  }
  return { stem: [para(`A solid cylinder has radius ${r} cm and height ${h} cm.`)], parts, type: 'calculation' };
};

T.pythagoras = (diff) => {
  const [a, c] = pick([[6, 8], [5, 12], [9, 12], [8, 15], [7, 24], [12, 16]]);
  const hyp = Math.sqrt(a * a + c * c);
  const parts = [
    leaf('a', [para(`Triangle ABC has a right angle at B. AB = ${a} cm and BC = ${c} cm. Calculate AC.`), lines(2)], 2, 'diagram_based',
      ans('final_value', `${hyp}\\text{ cm}`, `${hyp} cm`), [['M1', `${a}^2 + ${c}^2`], ['A1', String(hyp)]]),
  ];
  if (diff !== 'easy') {
    const L = int(5, 9), d = int(1, 3) + 0.5;
    const ht = Math.sqrt(L * L - d * d);
    parts.push(leaf('b', [para(`A ladder of length ${L} m leans against a vertical wall. The foot of the ladder is ${d} m from the wall on horizontal ground. Calculate how high up the wall the ladder reaches.`), lines(3)],
      3, 'calculation', ans('final_value', `${sig3(ht)}\\text{ m}`, `${sig3(ht)} m`), [['M1', `${L}^2 - ${d}^2`], ['M1', 'Square root'], ['A1', sig3(ht)]], { selectableAlone: true }));
  }
  return {
    stem: [para('The diagram shows a right-angled triangle. It is not drawn to scale.'), { type: 'image', asset_id: '@asset', width_mm: 70, alt: 'Right-angled triangle ABC with the right angle at B' }],
    parts, type: 'diagram_based', asset: true,
  };
};

T.trig = (diff) => {
  const ang = pick([25, 32, 38, 41, 53, 64]), H = int(6, 20);
  const opp = H * Math.sin((ang * Math.PI) / 180);
  const parts = [
    leaf('a', [para(`In a right-angled triangle the hypotenuse is ${H} cm and one angle is ${ang}°. Calculate the length of the side opposite this angle.`), lines(2)], 2, 'calculation',
      ans('final_value', `${sig3(opp)}\\text{ cm}`, `${sig3(opp)} cm`), [['M1', `${H} \\sin ${ang}^\\circ`], ['A1', sig3(opp)]]),
  ];
  if (diff !== 'easy') {
    const o = int(3, 12), adj = int(4, 15);
    const th = (Math.atan(o / adj) * 180) / Math.PI;
    parts.push(leaf('b', [para(`In another right-angled triangle, the side opposite angle `, m('\\theta'), ` is ${o} cm and the adjacent side is ${adj} cm. Calculate `, m('\\theta'), ' correct to 1 decimal place.'), lines(3)],
      3, 'calculation', ans('final_value', `\\theta = ${dp(th, 1)}^\\circ`, `${dp(th, 1)} degrees`), [['M1', `\\tan\\theta = \\frac{${o}}{${adj}}`], ['M1', 'Inverse tan'], ['A1', dp(th, 1)]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.averages = (diff) => {
  const freqs = [int(1, 6), int(2, 8), int(3, 9), int(1, 7), int(1, 5)];
  const total = freqs.reduce((s, f) => s + f, 0);
  const sum = freqs.reduce((s, f, i) => s + f * i, 0);
  const mode = freqs.indexOf(Math.max(...freqs));
  // only use the table if the mode is unique
  if (freqs.filter((f) => f === freqs[mode]).length > 1) freqs[mode] += 1;
  const tot2 = freqs.reduce((s, f) => s + f, 0), sum2 = freqs.reduce((s, f, i) => s + f * i, 0);
  const cum = []; freqs.reduce((s, f) => { cum.push(s + f); return s + f; }, 0);
  const medianAt = (k) => cum.findIndex((c) => c >= k);
  const median = tot2 % 2 === 1 ? medianAt((tot2 + 1) / 2) : (medianAt(tot2 / 2) + medianAt(tot2 / 2 + 1)) / 2;
  void total; void sum;
  const parts = [
    leaf('a', [para('Write down the mode.'), lines(1)], 1, 'data_response', ans('final_value', String(mode)), [['B1', String(mode)]]),
    leaf('b', [para('Find the median.'), lines(1)], 1, 'data_response', ans('final_value', String(median)), [['B1', String(median)]]),
    leaf('c', [para('Calculate the mean number of goals. Give your answer correct to 2 decimal places.'), lines(3)], diff === 'easy' ? 2 : 3, 'data_response',
      ans('final_value', dp(sum2 / tot2, 2)),
      diff === 'easy' ? [['M1', `\\frac{${sum2}}{${tot2}}`], ['A1', dp(sum2 / tot2, 2)]] : [['M1', '\\sum fx'], ['M1', `\\div ${tot2}`], ['A1', dp(sum2 / tot2, 2)]]),
  ];
  return {
    stem: [para(`The table shows the number of goals scored by a team in each of ${tot2} matches.`),
      table(['Goals', 'Frequency'], freqs.map((f, i) => [i, f]))],
    parts, type: 'data_response',
  };
};

T.probability = (diff) => {
  const r = int(2, 7), bl = int(2, 7), tot = r + bl;
  if (diff === 'easy') {
    const correct = frac(bl, tot);
    const opts = shuffle([correct, frac(r, tot), `\\frac{${bl}}{${r}}`, `\\frac{1}{${tot}}`]);
    const key = 'ABCD'[opts.indexOf(correct)];
    return {
      stem: null, type: 'multiple_choice',
      parts: [leaf('a', [para(`A bag contains ${r} red counters and ${bl} blue counters. A counter is taken at random. What is the probability that it is blue?`), options(opts)],
        1, 'multiple_choice', ans('mcq_key', key, key), [['B1', key]])],
    };
  }
  const parts = [
    leaf('a', [para('A counter is taken at random. Find the probability that it is red.'), lines(1)], 1, 'short_answer', ans('final_value', frac(r, tot)), [['B1', frac(r, tot)]]),
    leaf('b', [para('Two counters are taken at random without replacement. Find the probability that both counters are red.'), lines(3)], 3, 'calculation',
      ans('final_value', frac(r * (r - 1), tot * (tot - 1))),
      [['M1', `\\frac{${r}}{${tot}}`], ['M1', `\\times \\frac{${r - 1}}{${tot - 1}}`], ['A1', frac(r * (r - 1), tot * (tot - 1))]]),
  ];
  return { stem: [para(`A bag contains ${r} red counters and ${bl} blue counters only.`)], parts, type: 'structured' };
};

// ---- Physics (g = 10 N/kg throughout)

T.speed = (diff) => {
  const v = int(2, 30), tt = int(5, 60), d = v * tt;
  const parts = [
    leaf('a', [para('State the equation linking average speed, distance moved and time taken.'), lines(1)], 1, 'short_answer',
      ans('model_answer', '\\text{average speed} = \\frac{\\text{distance moved}}{\\text{time taken}}', 'speed = distance / time'), [['B1', 'Correct equation in words or symbols']]),
    leaf('b', [para(`A cyclist travels ${d} m in ${tt} s. Calculate the average speed of the cyclist.`), lines(2)], 2, 'calculation',
      ans('final_value', `${v}\\text{ m/s}`, `${v} m/s`), [['C1', `${d} \\div ${tt}`], ['A1', `${v} m/s`]]),
  ];
  if (diff === 'hard') {
    const d1 = int(2, 6) * 100, t1 = int(1, 4) * 50, d2 = int(2, 6) * 100, t2 = int(1, 4) * 50;
    parts.push(leaf('c', [para('The table shows two stages of a journey. Calculate the average speed for the whole journey.'),
      table(['Stage', 'Distance / m', 'Time / s'], [[1, d1, t1], [2, d2, t2]]), lines(3)], 3, 'data_response',
      ans('final_value', `${sig3((d1 + d2) / (t1 + t2))}\\text{ m/s}`, `${sig3((d1 + d2) / (t1 + t2))} m/s`),
      [['C1', `Total distance ${d1 + d2} m`], ['C1', `Total time ${t1 + t2} s`], ['A1', sig3((d1 + d2) / (t1 + t2))]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.acceleration = (diff) => {
  const u = int(0, 10), a = int(1, 4), tt = int(2, 8), v = u + a * tt;
  const parts = [
    leaf('a', [para(`A car accelerates uniformly from ${u} m/s to ${v} m/s in ${tt} s. Calculate its acceleration.`), lines(2)], 2, 'calculation',
      ans('final_value', `${a}\\text{ m/s}^2`, `${a} m/s^2`), [['C1', `(${v} - ${u}) \\div ${tt}`], ['A1', `${a} m/s^2`]]),
  ];
  if (diff !== 'easy') {
    parts.push(leaf('b', [para('Calculate the distance travelled by the car while it accelerates.'), lines(3)], 3, 'calculation',
      ans('final_value', `${((u + v) / 2) * tt}\\text{ m}`, `${((u + v) / 2) * tt} m`), [['C1', 'Area under velocity-time graph or average velocity'], ['C1', `\\frac{${u} + ${v}}{2} \\times ${tt}`], ['A1', String(((u + v) / 2) * tt)]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.fma = (diff) => {
  const mass = int(2, 20) * 50, a = int(1, 4);
  const parts = [
    leaf('a', [para('State the equation linking resultant force, mass and acceleration.'), lines(1)], 1, 'short_answer',
      ans('model_answer', 'F = ma', 'F = m a'), [['B1', 'F = ma']]),
    leaf('b', [para(`A resultant force of ${mass * a} N acts on a car of mass ${mass} kg. Calculate the acceleration of the car.`), lines(2)], 2, 'calculation',
      ans('final_value', `${a}\\text{ m/s}^2`, `${a} m/s^2`), [['C1', `${mass * a} \\div ${mass}`], ['A1', `${a} m/s^2`]]),
  ];
  if (diff !== 'easy') {
    const drive = int(3, 9) * 500, fr = int(1, 5) * 100, res = drive - fr;
    parts.push(container('c', [para(`The driving force on a van of mass ${mass} kg is ${drive} N. The total resistive force is ${fr} N.`)], [
      leaf('i', [para('Calculate the resultant force on the van.'), lines(1)], 1, 'calculation', ans('final_value', `${res}\\text{ N}`, `${res} N`), [['B1', `${res} N`]]),
      leaf('ii', [para('Calculate the acceleration of the van.'), lines(2)], 2, 'calculation',
        ans('final_value', `${sig3(res / mass)}\\text{ m/s}^2`, `${sig3(res / mass)} m/s^2`), [['C1', `${res} \\div ${mass}`], ['A1', sig3(res / mass)]]),
    ]));
  }
  return { stem: null, parts, type: 'structured' };
};

T.momentum = (diff) => {
  const m1 = int(1, 5) * 200, v1 = int(2, 9), m2 = int(1, 5) * 200;
  const p = m1 * v1, vf = p / (m1 + m2);
  const parts = [
    leaf('a', [para(`A trolley of mass ${m1} g moves at ${v1} m/s. Calculate its momentum.`), lines(2)], 2, 'calculation',
      ans('final_value', `${sig3(p / 1000)}\\text{ kg m/s}`, `${sig3(p / 1000)} kg m/s`), [['C1', `${m1 / 1000} \\times ${v1}`], ['A1', sig3(p / 1000)]]),
    leaf('b', [para(`It collides with a stationary trolley of mass ${m2} g and they move off together. Calculate their speed after the collision.`), lines(3)],
      diff === 'easy' ? 2 : 3, 'calculation', ans('final_value', `${sig3(vf)}\\text{ m/s}`, `${sig3(vf)} m/s`),
      diff === 'easy' ? [['C1', 'Momentum conserved'], ['A1', sig3(vf)]] : [['C1', 'Momentum before = momentum after'], ['C1', `\\div ${(m1 + m2) / 1000}`], ['A1', sig3(vf)]]),
  ];
  return { stem: null, parts, type: 'calculation' };
};

T.moments = (diff) => {
  const W = int(2, 9) * 50, d1 = int(2, 8) * 10, d2 = int(3, 9) * 10;
  const F = (W * d1) / d2;
  const parts = [
    leaf('a', [para('Define the moment of a force about a pivot.'), lines(2)], 2, 'short_answer',
      ans('model_answer', '\\text{force} \\times \\text{perpendicular distance from the pivot}', 'force x perpendicular distance from pivot'),
      [['B1', 'Force multiplied by distance'], ['B1', 'Perpendicular distance from the pivot']]),
    leaf('b', [para(`A uniform beam is balanced on a pivot. A weight of ${W} N hangs ${d1} cm to the left of the pivot. Calculate the force needed ${d2} cm to the right of the pivot to keep the beam balanced.`), lines(3)],
      3, 'calculation', ans('final_value', `${sig3(F)}\\text{ N}`, `${sig3(F)} N`), [['C1', 'Clockwise moment = anticlockwise moment'], ['C1', `${W} \\times ${d1} = F \\times ${d2}`], ['A1', sig3(F)]]),
  ];
  return { stem: null, parts, type: diff === 'easy' ? 'short_answer' : 'structured' };
};

T.ohm = (diff) => {
  const R = pick([2, 4, 5, 6, 8, 10, 12, 15, 20]), I = pick([0.5, 1.5, 2, 2.5, 3]), V = R * I;
  const parts = [
    leaf('a', [para(`The potential difference across a resistor of ${R} Ω is ${V} V. Calculate the current in the resistor.`), lines(2)], 2, 'calculation',
      ans('final_value', `${I}\\text{ A}`, `${I} A`), [['C1', `I = V \\div R = ${V} \\div ${R}`], ['A1', `${I} A`]]),
  ];
  if (diff !== 'easy') {
    const tt = int(1, 5) * 60;
    parts.push(leaf('b', [para(`Calculate the charge that flows through the resistor in ${tt / 60} minute${tt === 60 ? '' : 's'}.`), lines(2)], 3, 'calculation',
      ans('final_value', `${I * tt}\\text{ C}`, `${I * tt} C`), [['C1', `t = ${tt} s`], ['C1', `Q = ${I} \\times ${tt}`], ['A1', `${I * tt} C`]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.resistors = (diff) => {
  const [r1, r2] = pick([[6, 3], [12, 6], [20, 5], [10, 10], [4, 12], [30, 6], [6, 12]]);
  const par = (r1 * r2) / (r1 + r2);
  const parts = [
    leaf('a', [para(`Calculate the total resistance when a ${r1} Ω resistor and a ${r2} Ω resistor are connected in series.`), lines(1)], 1, 'calculation',
      ans('final_value', `${r1 + r2}\\ \\Omega`, `${r1 + r2} ohm`), [['B1', String(r1 + r2)]]),
    leaf('b', [para('Calculate the total resistance when the same two resistors are connected in parallel.'), lines(3)], diff === 'easy' ? 2 : 3, 'calculation',
      ans('final_value', `${sig3(par)}\\ \\Omega`, `${sig3(par)} ohm`),
      diff === 'easy' ? [['C1', `\\frac{1}{R} = \\frac{1}{${r1}} + \\frac{1}{${r2}}`], ['A1', sig3(par)]]
        : [['C1', `\\frac{1}{R} = \\frac{1}{${r1}} + \\frac{1}{${r2}}`], ['C1', 'Inverts correctly'], ['A1', sig3(par)]]),
  ];
  if (diff === 'hard') {
    parts.push(leaf('c', [para('Explain why the total resistance in parallel is less than either resistor on its own.'), lines(3)], 2, 'essay',
      ans('model_answer', '\\text{More paths for the current; total current increases for the same p.d.}', 'more paths for current so total current increases for same p.d.'),
      [['B1', 'More than one path for the charge'], ['B1', 'Larger total current for the same potential difference']]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.power = (diff) => {
  const I = pick([2, 4, 5, 8, 10]), V = 230, P = I * V;
  const hours = int(2, 6), price = int(15, 35);
  const kwh = (P / 1000) * hours;
  const parts = [
    leaf('a', [para(`An electric heater takes a current of ${I} A from a ${V} V supply. Calculate its power.`), lines(2)], 2, 'calculation',
      ans('final_value', `${P}\\text{ W}`, `${P} W`), [['C1', `${I} \\times ${V}`], ['A1', `${P} W`]]),
  ];
  if (diff !== 'easy') {
    parts.push(container('b', [para(`The heater is used for ${hours} hours. Electricity costs ${price}p per kWh.`)], [
      leaf('i', [para('Calculate the energy transferred in kWh.'), lines(2)], 2, 'calculation', ans('final_value', `${sig3(kwh)}\\text{ kWh}`, `${sig3(kwh)} kWh`),
        [['C1', `${P / 1000} \\times ${hours}`], ['A1', sig3(kwh)]]),
      leaf('ii', [para('Calculate the cost of using the heater.'), lines(1)], 1, 'calculation', ans('final_value', `${sig3(kwh * price)}\\text{p}`, `${sig3(kwh * price)}p`),
        [['B1', `${sig3(kwh * price)}p (FT their (i))`]]),
    ]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.waveEq = (diff) => {
  const f = pick([50, 100, 200, 250, 400, 500]), lam = pick([0.5, 1.5, 2, 3, 4, 6]);
  const v = f * lam;
  if (diff === 'easy') {
    const opts = shuffle([`${v}\\text{ m/s}`, `${sig3(f / lam)}\\text{ m/s}`, `${sig3(lam / f)}\\text{ m/s}`, `${f + lam}\\text{ m/s}`]);
    const key = 'ABCD'[opts.indexOf(`${v}\\text{ m/s}`)];
    return {
      stem: null, type: 'multiple_choice',
      parts: [leaf('a', [para(`A wave has a frequency of ${f} Hz and a wavelength of ${lam} m. What is the speed of the wave?`), options(opts)], 1, 'multiple_choice',
        ans('mcq_key', key, key), [['B1', key]])],
    };
  }
  const parts = [
    leaf('a', [para('State the equation linking wave speed, frequency and wavelength.'), lines(1)], 1, 'short_answer', ans('model_answer', 'v = f\\lambda', 'v = f lambda'), [['B1', 'v = f\\lambda']]),
    leaf('b', [para(`A sound wave has a frequency of ${f} Hz and a wavelength of ${lam} m. Calculate its speed.`), lines(2)], 2, 'calculation',
      ans('final_value', `${v}\\text{ m/s}`, `${v} m/s`), [['C1', `${f} \\times ${lam}`], ['A1', `${v} m/s`]]),
  ];
  if (diff === 'hard') {
    parts.push(leaf('c', [para('Describe the difference between a transverse wave and a longitudinal wave.'), lines(3)], 2, 'essay',
      ans('model_answer', '\\text{Transverse: oscillations perpendicular to energy transfer; longitudinal: parallel}', 'transverse perpendicular, longitudinal parallel'),
      [['B1', 'Transverse: vibrations at right angles to the direction of energy transfer'], ['B1', 'Longitudinal: vibrations parallel to the direction of energy transfer']]));
  }
  return { stem: null, parts, type: 'structured' };
};

T.snell = (diff) => {
  const i = pick([30, 35, 40, 45, 50, 60]), nIdx = pick([1.33, 1.45, 1.5, 1.6]);
  const r = (Math.asin(Math.sin((i * Math.PI) / 180) / nIdx) * 180) / Math.PI;
  const parts = [
    leaf('a', [para('Explain why light changes direction when it passes from air into glass at an angle.'), lines(3)], 2, 'essay',
      ans('model_answer', '\\text{Light slows down in glass, so it bends towards the normal}', 'light slows down in glass so it refracts'),
      [['B1', 'Speed of light decreases in glass'], ['B1', 'Bends towards the normal']]),
    leaf('b', [para(`A ray of light enters a block with refractive index ${nIdx} at an angle of incidence of ${i}°. Calculate the angle of refraction.`), lines(3)], 3, 'calculation',
      ans('final_value', `${dp(r, 1)}^\\circ`, `${dp(r, 1)} degrees`), [['C1', `n = \\frac{\\sin i}{\\sin r}`], ['C1', `\\sin r = \\frac{\\sin ${i}^\\circ}{${nIdx}}`], ['A1', dp(r, 1)]]),
  ];
  if (diff === 'hard') {
    const c = (Math.asin(1 / nIdx) * 180) / Math.PI;
    parts.push(leaf('c', [para('Calculate the critical angle for this material.'), lines(2)], 2, 'calculation',
      ans('final_value', `${dp(c, 1)}^\\circ`, `${dp(c, 1)} degrees`), [['C1', `\\sin c = \\frac{1}{${nIdx}}`], ['A1', dp(c, 1)]]));
  }
  return { stem: null, parts, type: 'structured' };
};

T.energy = (diff) => {
  const mass = int(1, 8), h = int(2, 20), gpe = mass * 10 * h;
  const v = Math.sqrt(2 * 10 * h);
  const parts = [
    leaf('a', [para(`A ball of mass ${mass} kg is lifted through a height of ${h} m. Calculate the gain in gravitational potential energy. (g = 10 N/kg)`), lines(2)], 2, 'calculation',
      ans('final_value', `${gpe}\\text{ J}`, `${gpe} J`), [['C1', `${mass} \\times 10 \\times ${h}`], ['A1', `${gpe} J`]]),
  ];
  if (diff !== 'easy') {
    parts.push(leaf('b', [para('The ball is dropped from this height. Assuming no air resistance, calculate its speed just before it hits the ground.'), lines(3)], 3, 'calculation',
      ans('final_value', `${sig3(v)}\\text{ m/s}`, `${sig3(v)} m/s`), [['C1', 'GPE lost = KE gained'], ['C1', `\\frac{1}{2} m v^2 = ${gpe}`], ['A1', sig3(v)]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

T.efficiency = (diff) => {
  const ein = int(2, 10) * 100, eff = pick([20, 25, 40, 60, 75, 80]), eout = (ein * eff) / 100;
  const parts = [
    leaf('a', [para(`A motor is supplied with ${ein} J of energy and transfers ${eout} J usefully. Calculate its efficiency.`), lines(2)], 2, 'calculation',
      ans('final_value', `${eff}\\%`, `${eff}%`), [['C1', `\\frac{${eout}}{${ein}} \\times 100`], ['A1', `${eff}%`]]),
    leaf('b', [para('Calculate the energy wasted.'), lines(1)], 1, 'calculation', ans('final_value', `${ein - eout}\\text{ J}`, `${ein - eout} J`), [['B1', `${ein - eout} J`]]),
  ];
  if (diff === 'hard') {
    parts.push(leaf('c', [para('Suggest one way of making the motor more efficient and explain how it works.'), lines(3)], 2, 'essay',
      ans('model_answer', '\\text{Lubricate moving parts to reduce friction, so less energy is wasted as heat}', 'lubricate to reduce friction'),
      [['B1', 'Valid method, e.g. lubrication'], ['B1', 'Linked explanation: less energy dissipated as thermal energy']]));
  }
  return { stem: null, parts, type: diff === 'hard' ? 'structured' : 'calculation' };
};

T.density = (diff) => {
  const rho = pick([800, 1000, 2700, 7800, 8900, 11300]), V = pick([0.002, 0.005, 0.01, 0.02]);
  const mass = rho * V;
  const parts = [
    leaf('a', [para(`A block has a mass of ${sig3(mass)} kg and a volume of ${V} m³. Calculate its density.`), lines(2)], 2, 'calculation',
      ans('final_value', `${rho}\\text{ kg/m}^3`, `${rho} kg/m^3`), [['C1', `${sig3(mass)} \\div ${V}`], ['A1', `${rho} kg/m^3`]]),
  ];
  if (diff !== 'easy') {
    parts.push(leaf('b', [para('Describe how a student could measure the volume of an irregularly shaped stone.'), lines(4)], 3, 'essay',
      ans('model_answer', '\\text{Displacement: lower the stone into a eureka can and measure the overflow in a measuring cylinder}', 'displacement method'),
      [['B1', 'Fill a displacement (eureka) can or measuring cylinder with water'], ['B1', 'Lower stone in fully'], ['B1', 'Volume of water displaced = volume of stone']]));
  }
  return { stem: null, parts, type: diff === 'easy' ? 'calculation' : 'structured' };
};

T.pressure = (diff) => {
  const F = int(2, 9) * 100, A = pick([0.02, 0.04, 0.05, 0.1, 0.25]);
  const p = F / A;
  const parts = [
    leaf('a', [para(`A box exerts a force of ${F} N on an area of ${A} m². Calculate the pressure.`), lines(2)], 2, 'calculation',
      ans('final_value', `${sig3(p)}\\text{ Pa}`, `${sig3(p)} Pa`), [['C1', `${F} \\div ${A}`], ['A1', `${sig3(p)} Pa`]]),
  ];
  if (diff !== 'easy') {
    const h = int(2, 30), rho = 1000;
    parts.push(leaf('b', [para(`Calculate the pressure due to the water at a depth of ${h} m. (density of water = ${rho} kg/m³, g = 10 N/kg)`), lines(2)], 2, 'calculation',
      ans('final_value', `${h * rho * 10}\\text{ Pa}`, `${h * rho * 10} Pa`), [['C1', `${h} \\times ${rho} \\times 10`], ['A1', `${h * rho * 10} Pa`]]));
  }
  return { stem: null, parts, type: 'calculation' };
};

// ---------------------------------------------------------------- academic structure

const boards = [
  { key: 'cie', slug: 'cambridge-international', name: 'Cambridge International (sample)', short: 'CIE', country: 'GB', url: 'https://example.org/sample-board-a' },
  { key: 'edx', slug: 'pearson-edexcel', name: 'Pearson Edexcel (sample)', short: 'Edexcel', country: 'GB', url: 'https://example.org/sample-board-b' },
];
const quals = [
  { key: 'cie-igcse', board: 'cie', slug: 'igcse', name: 'IGCSE', level: 'Level 1/2' },
  { key: 'edx-igcse', board: 'edx', slug: 'international-gcse', name: 'International GCSE', level: 'Level 1/2' },
];
const subjects = [
  { key: 'mathematics', name: 'Mathematics' },
  { key: 'physics', name: 'Physics' },
];

// [code, title, template, v2Only?]
const mathsTree = [
  ['C1', 'Number', [
    ['C1.1', 'Integers and primes', [['C1.1.1', 'Prime factorisation', 'primeFactor'], ['C1.1.2', 'HCF and LCM', 'hcfLcm']]],
    ['C1.2', 'Percentages and ratio', [['C1.2.1', 'Percentage change', 'percent'], ['C1.2.2', 'Ratio and proportion', 'ratio']]],
  ]],
  ['C2', 'Algebra', [
    ['C2.1', 'Expressions', [['C2.1.1', 'Expanding and factorising', 'expandFactor'], ['C2.1.2', 'Laws of indices', 'indices', true]]],
    ['C2.2', 'Equations', [['C2.2.1', 'Linear equations', 'linear'], ['C2.2.2', 'Quadratic equations', 'quadratic'], ['C2.2.3', 'Simultaneous equations', 'simultaneous']]],
    ['C2.3', 'Sequences', [['C2.3.1', 'The nth term', 'sequence']]],
  ]],
  ['C3', 'Geometry and measure', [
    ['C3.1', 'Angles', [['C3.1.1', 'Angles in polygons', 'polygonAngles']]],
    ['C3.2', 'Mensuration', [['C3.2.1', 'Circles', 'circle'], ['C3.2.2', 'Prisms and cylinders', 'cylinder']]],
    ['C3.3', 'Trigonometry', [['C3.3.1', "Pythagoras' theorem", 'pythagoras'], ['C3.3.2', 'Right-angled trigonometry', 'trig']]],
  ]],
  ['C4', 'Statistics and probability', [
    ['C4.1', 'Averages', [['C4.1.1', 'Averages from frequency tables', 'averages']]],
    ['C4.2', 'Probability', [['C4.2.1', 'Single and combined events', 'probability']]],
  ]],
];
const physicsTree = [
  ['P1', 'Forces and motion', [
    ['P1.1', 'Motion', [['P1.1.1', 'Speed', 'speed'], ['P1.1.2', 'Acceleration', 'acceleration']]],
    ['P1.2', 'Forces', [['P1.2.1', "Newton's second law", 'fma'], ['P1.2.2', 'Momentum', 'momentum', true], ['P1.2.3', 'Moments', 'moments']]],
  ]],
  ['P2', 'Electricity', [
    ['P2.1', 'Circuits', [['P2.1.1', "Ohm's law and charge", 'ohm'], ['P2.1.2', 'Series and parallel resistors', 'resistors']]],
    ['P2.2', 'Electrical energy', [['P2.2.1', 'Power and cost', 'power']]],
  ]],
  ['P3', 'Waves', [
    ['P3.1', 'Wave properties', [['P3.1.1', 'The wave equation', 'waveEq']]],
    ['P3.2', 'Light', [['P3.2.1', 'Refraction', 'snell']]],
  ]],
  ['P4', 'Energy and matter', [
    ['P4.1', 'Energy stores', [['P4.1.1', 'Kinetic and potential energy', 'energy'], ['P4.1.2', 'Efficiency', 'efficiency']]],
    ['P4.2', 'Solids, liquids and gases', [['P4.2.1', 'Density', 'density'], ['P4.2.2', 'Pressure', 'pressure']]],
  ]],
];

const syllabuses = [
  {
    key: 'cie-0580', board: 'cie', qual: 'cie-igcse', subject: 'mathematics', code: '0580', title: 'Mathematics (sample syllabus)', tree: mathsTree,
    aos: [['AO1', 'Knowledge and understanding of mathematical techniques', 50], ['AO2', 'Analyse, interpret and communicate mathematically', 50]],
    sessions: [['May/June', 6, 's'], ['October/November', 11, 'w']],
    papers: [
      { number: '2', variant: '2', component: '22', tier: 'extended', title: 'Paper 2 (Extended)', minutes: 90 },
      { number: '4', variant: '2', component: '42', tier: 'extended', title: 'Paper 4 (Extended)', minutes: 150 },
    ],
  },
  {
    key: 'edx-4ph1', board: 'edx', qual: 'edx-igcse', subject: 'physics', code: '4PH1', title: 'Physics (sample specification)', tree: physicsTree,
    aos: [['AO1', 'Knowledge and understanding', 40], ['AO2', 'Application of knowledge', 40], ['AO3', 'Experimental skills and analysis', 20]],
    sessions: [['January', 1, 'jan'], ['May/June', 6, 'jun']],
    papers: [
      { number: '1P', variant: null, component: '1P', tier: null, title: 'Paper 1', minutes: 120 },
      { number: '2P', variant: null, component: '2P', tier: null, title: 'Paper 2', minutes: 75 },
    ],
  },
];
const versions = [
  { key: 'v1', label: '2020–2022', first: 2020, last: 2022, from: '2019-09-01', to: '2022-12-31', status: 'retired' },
  { key: 'v2', label: '2023–2025', first: 2023, last: 2025, from: '2022-09-01', to: '2025-12-31', status: 'active' },
];
const years = [2022, 2023, 2024, 2025];
const versionForYear = (y) => (y <= 2022 ? 'v1' : 'v2');

const questionTypes = [
  ['multiple_choice', 'Multiple choice', 'One correct option from a list'],
  ['short_answer', 'Short answer', 'A brief written or numerical answer'],
  ['structured', 'Structured', 'Several linked parts building on each other'],
  ['essay', 'Extended response', 'Explain, describe or discuss in sentences'],
  ['calculation', 'Calculation', 'Numerical working leading to a value'],
  ['data_response', 'Data response', 'Answers based on a table, graph or data set'],
  ['diagram_based', 'Diagram based', 'Answers based on a given diagram'],
];
const difficulties = [['easy', 'Easy', 1], ['medium', 'Medium', 2], ['hard', 'Hard', 3]];

// ---------------------------------------------------------------- SQL output

const out = [];
const emit = (s) => out.push(s);
// Rows that the reference-data migration also creates (same name-based ids) are skipped if present.
const SHARED = new Set(['question_types', 'difficulty_levels', 'plans', 'plan_features', 'paper_templates', 'subjects']);
const insert = (table, row) => {
  const cols = Object.keys(row);
  const tail = SHARED.has(table) ? ' on conflict do nothing' : '';
  emit(`insert into public.${table} (${cols.join(', ')}) values (${cols.map((c) => row[c]).join(', ')})${tail};`);
};

emit('-- GENERATED by supabase/seed/generate_seed.mjs — do not edit by hand; edit the generator and re-run it.');
emit('-- Sample data for local development and tests. All questions are original sample content written');
emit('-- for testing (provenance {"source":"original sample written for testing"}); none are copied from');
emit('-- real past papers. Board names are marked "(sample)"; Drive file ids are fake.');
emit('begin;');
emit('');

// lookups
emit('-- lookups');
for (const [slug, name, desc] of questionTypes) insert('question_types', { id: q(uuid(`qt:${slug}`)), slug: q(slug), name: q(name), description: q(desc) });
for (const [slug, name, rank] of difficulties) insert('difficulty_levels', { id: q(uuid(`dl:${slug}`)), slug: q(slug), name: q(name), rank: n(rank) });
for (const [slug, name] of [['calculator', 'Calculator'], ['non-calculator', 'Non-calculator'], ['multi-step', 'Multi-step'], ['practical', 'Practical skills']]) {
  insert('tags', { id: q(uuid(`tag:${slug}`)), slug: q(slug), name: q(name) });
}

// plans
emit('');
emit('-- plans and features (the free plan has no feature rows: paper generation is unlimited)');
insert('plans', { id: q(uuid('plan:free')), slug: q('free'), name: q('Free'), is_active: 'true' });
insert('plans', { id: q(uuid('plan:premium')), slug: q('premium'), name: q('Premium'), is_active: 'true' });
for (const [key, limit] of [
  ['pdf.no_platform_watermark', null], ['pdf.custom_watermark', null], ['pdf.custom_branding', null], ['templates.save', 50],
  ['ai.generate', null], ['ai.answers', null], ['ai.mark_schemes', null], ['ai.monthly_credits', 200],
]) insert('plan_features', { plan_id: q(uuid('plan:premium')), feature_key: q(key), limit_value: n(limit) });

insert('paper_templates', {
  id: q(uuid('template:classic')), owner_user_id: 'null', name: q('Classic exam paper'),
  settings: j({ cover: { show: true }, header: { left: '{title}', right: '{date}' }, footer: { center: 'Page {page} of {pages}' }, typography: { font: 'serif', size_pt: 11 }, margins_mm: [20, 18, 20, 18], watermark: { kind: 'platform' } }),
  schema_version: '1',
});

// boards, qualifications, subjects
emit('');
emit('-- academic structure');
for (const bd of boards) insert('exam_boards', { id: q(uuid(`board:${bd.key}`)), slug: q(bd.slug), name: q(bd.name), short_name: q(bd.short), country_code: q(bd.country), website_url: q(bd.url) });
for (const ql of quals) insert('qualifications', { id: q(uuid(`qual:${ql.key}`)), board_id: q(uuid(`board:${ql.board}`)), slug: q(ql.slug), name: q(ql.name), level_label: q(ql.level) });
for (const s of subjects) insert('subjects', { id: q(uuid(`subject:${s.key}`)), slug: q(s.key), name: q(s.name) });

const nodeIndex = {}; // `${syl}:${ver}:${code}` -> {id, template}
const templateNode = {}; // `${syl}:${ver}:${template}` -> node id
const fakeHex = (key, len) => sha256(key).slice(0, len);
let fileCounter = 0;

for (const syl of syllabuses) {
  const sylId = uuid(`syl:${syl.key}`);
  insert('syllabuses', { id: q(sylId), board_id: q(uuid(`board:${syl.board}`)), qualification_id: q(uuid(`qual:${syl.qual}`)), subject_id: q(uuid(`subject:${syl.subject}`)), code: q(syl.code), title: q(syl.title) });
  for (const ver of versions) {
    const verId = uuid(`ver:${syl.key}:${ver.key}`);
    // the syllabus document itself
    const sdId = uuid(`doc:${syl.key}:${ver.key}:syllabus`);
    const fileName = `${syl.code}_syllabus_${ver.first}-${ver.last}_sample.pdf`;
    insert('source_documents', {
      id: q(sdId), kind: q('syllabus'), exam_paper_id: 'null', storage_provider: q('gdrive'),
      external_file_id: q(`fake-drive-${fakeHex(fileName, 24)}`), external_folder_id: q(`fake-folder-${fakeHex(syl.key + 'syllabus', 12)}`),
      file_name: q(fileName), mime_type: q('application/pdf'), size_bytes: n(200000 + (++fileCounter) * 1013), page_count: n(40),
      sha256: q(sha256(`file:${fileName}`)), licence_status: q('permitted'), rights_holder: q('PapaWiz sample data'),
      provenance: j({ source: 'original sample written for testing' }), ingestion_status: q('processed'),
    });
    insert('syllabus_versions', {
      id: q(verId), syllabus_id: q(sylId), version_label: q(ver.label), first_exam_year: n(ver.first), last_exam_year: n(ver.last),
      effective_from: q(ver.from), effective_to: q(ver.to), status: q(ver.status), syllabus_document_id: q(sdId),
    });
    for (const [code, desc, w] of syl.aos) insert('assessment_objectives', { id: q(uuid(`ao:${syl.key}:${ver.key}:${code}`)), syllabus_version_id: q(verId), code: q(code), description: q(desc), weighting_percent: n(w) });

    syl.tree.forEach(([cCode, cTitle, topics], ci) => {
      const cId = uuid(`node:${syl.key}:${ver.key}:${cCode}`);
      insert('syllabus_nodes', { id: q(cId), syllabus_version_id: q(verId), parent_id: 'null', level: q('chapter'), code: q(cCode), title: q(cTitle), sort_order: n(ci + 1) });
      topics.forEach(([tCode, tTitle, subs], ti) => {
        const tId = uuid(`node:${syl.key}:${ver.key}:${tCode}`);
        insert('syllabus_nodes', { id: q(tId), syllabus_version_id: q(verId), parent_id: q(cId), level: q('topic'), code: q(tCode), title: q(tTitle), sort_order: n(ti + 1) });
        subs.filter(([, , , v2Only]) => !(v2Only && ver.key === 'v1')).forEach(([sCode, sTitle, tpl], si) => {
          const sId = uuid(`node:${syl.key}:${ver.key}:${sCode}`);
          insert('syllabus_nodes', { id: q(sId), syllabus_version_id: q(verId), parent_id: q(tId), level: q('subtopic'), code: q(sCode), title: q(sTitle), sort_order: n(si + 1) });
          insert('learning_objectives', { id: q(uuid(`lo:${syl.key}:${ver.key}:${sCode}`)), syllabus_node_id: q(sId), code: q(`${sCode}.1`), statement: q(`Candidates should be able to work with ${sTitle.toLowerCase()}.`), sort_order: '1' });
          nodeIndex[`${syl.key}:${ver.key}:${sCode}`] = sId;
          templateNode[`${syl.key}:${ver.key}:${tpl}`] = sId;
        });
        nodeIndex[`${syl.key}:${ver.key}:${tCode}`] = tId;
      });
      nodeIndex[`${syl.key}:${ver.key}:${cCode}`] = cId;
    });
  }
  // lineage v1 -> v2 for every node code present in both versions
  for (const key of Object.keys(nodeIndex).filter((k) => k.startsWith(`${syl.key}:v1:`))) {
    const code = key.split(':')[2];
    const to = nodeIndex[`${syl.key}:v2:${code}`];
    if (to) insert('syllabus_node_lineage', { from_node_id: q(nodeIndex[key]), to_node_id: q(to), relation: q('same') });
  }
}

// sessions, papers, documents, questions
emit('');
emit('-- sessions, papers, source documents and questions');
const SAMPLE = { source: 'original sample written for testing' };
const verifiedAt = '2026-12-01 09:00:00+00';
const hashSeen = new Map();
let questionCount = 0;

for (const syl of syllabuses) {
  const boardId = uuid(`board:${syl.board}`);
  // spread templates evenly: cycle through a shuffled list of the syllabus's templates
  const allTemplates = syl.tree.flatMap(([, , topics]) => topics.flatMap(([, , subs]) => subs.map(([code, , tpl, v2Only]) => ({ code, tpl, v2Only }))));
  let queue = [];
  const nextTemplate = (verKey) => {
    for (let guard = 0; guard < 100; guard++) {
      if (queue.length === 0) queue = shuffle(allTemplates);
      const cand = queue.shift();
      if (!(cand.v2Only && verKey === 'v1')) return cand;
    }
    throw new Error('no template');
  };

  for (const year of years) {
    for (const [series, month, short] of syl.sessions) {
      const sessId = uuid(`sess:${syl.board}:${year}:${series}`);
      if (syl === syllabuses.find((s) => s.board === syl.board)) {
        insert('exam_sessions', { id: q(sessId), board_id: q(boardId), year: n(year), series: q(series), month: n(month) });
      }
      const verKey = versionForYear(year);
      const verId = uuid(`ver:${syl.key}:${verKey}`);
      for (const paper of syl.papers) {
        const pKey = `${syl.key}:${year}:${short}:${paper.component}`;
        const paperId = uuid(`paper:${pKey}`);
        const yy = String(year).slice(2);
        const qpName = `${syl.code}_${short}${yy}_qp_${paper.component}_sample.pdf`;
        const msName = `${syl.code}_${short}${yy}_ms_${paper.component}_sample.pdf`;
        const qpId = uuid(`doc:${pKey}:qp`), msId = uuid(`doc:${pKey}:ms`);

        // build 4 questions, ordered easy -> hard
        const diffs = shuffle(['easy', 'easy', 'medium', 'medium', 'hard', 'hard']).slice(0, 4)
          .sort((a, c) => ['easy', 'medium', 'hard'].indexOf(a) - ['easy', 'medium', 'hard'].indexOf(c));
        const built = diffs.map((diff) => {
          const tplInfo = nextTemplate(verKey);
          return { diff, tplInfo, ...T[tplInfo.tpl](diff) };
        });
        const sumMarks = (parts) => parts.reduce((s, p) => s + (p.children ? sumMarks(p.children) : p.marks), 0);
        const paperMarks = built.reduce((s, x) => s + sumMarks(x.parts), 0);

        insert('exam_papers', {
          id: q(paperId), syllabus_version_id: q(verId), session_id: q(sessId), paper_number: q(paper.number), variant: q(paper.variant),
          component_code: q(paper.component), tier: q(paper.tier), title: q(`${paper.title} — ${series} ${year} (sample)`),
          duration_minutes: n(paper.minutes), total_marks: n(paperMarks),
        });
        for (const [docId, name, kind] of [[qpId, qpName, 'question_paper'], [msId, msName, 'mark_scheme']]) {
          insert('source_documents', {
            id: q(docId), kind: q(kind), exam_paper_id: q(paperId), storage_provider: q('gdrive'),
            external_file_id: q(`fake-drive-${fakeHex(name, 24)}`), external_folder_id: q(`fake-folder-${fakeHex(syl.key + kind, 12)}`),
            file_name: q(name), mime_type: q('application/pdf'), size_bytes: n(150000 + (++fileCounter) * 977), page_count: n(kind === 'question_paper' ? 16 : 8),
            sha256: q(sha256(`file:${name}`)), licence_status: q('permitted'), rights_holder: q('PapaWiz sample data'),
            provenance: j(SAMPLE), ingestion_status: q('processed'),
          });
        }

        built.forEach((qq, qi) => {
          const qNum = String(qi + 1);
          const qId = uuid(`q:${pKey}:${qNum}`);
          const primaryNode = templateNode[`${syl.key}:${verKey}:${qq.tplInfo.tpl}`];
          const assetId = uuid(`asset:${pKey}:${qNum}`);
          const stemBlocks = qq.stem ? qq.stem.map((blk) => (blk.type === 'image' ? { ...blk, asset_id: assetId } : blk)) : null;
          const score = { easy: 0.25, medium: 0.5, hard: 0.78 }[qq.diff] + (int(0, 8) - 4) / 100;

          // plain text for the content hash (same normalisation idea as ingestion: lower case, single spaces)
          const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join(' ')
            : node && typeof node === 'object' ? [node.text, node.tex, ...Object.values(node).filter((v) => typeof v === 'object').map(textOf)].filter(Boolean).join(' ')
              : '');
          const flat = (parts) => parts.map((p) => `${textOf(p.blocks)} ${p.children ? flat(p.children) : ''}`).join(' ');
          const norm = `${stemBlocks ? textOf(stemBlocks) : ''} ${flat(qq.parts)}`.toLowerCase().replace(/\s+/g, ' ').trim();
          const contentHash = sha256(norm);
          const dupOf = hashSeen.get(contentHash) ?? null;
          if (!dupOf) hashSeen.set(contentHash, qId);

          insert('questions', {
            id: q(qId), exam_paper_id: q(paperId), source_document_id: q(qpId), syllabus_version_id: q(verId),
            question_number: q(qNum), sort_order: n(qi + 1), stem: stemBlocks ? j(doc(...stemBlocks)) : 'null',
            primary_type_id: q(uuid(`qt:${qq.type}`)), difficulty_level_id: q(uuid(`dl:${qq.diff}`)), difficulty_score: dp(score, 3),
            difficulty_source: q('admin'), page_start: n(2 + qi * 3), page_end: n(4 + qi * 3), status: q('approved'),
            licence_status: q('permitted'), provenance: j(SAMPLE), content_hash: q(contentHash), duplicate_of_id: q(dupOf),
            extraction_confidence: '1.000', verified_at: q(verifiedAt),
          });
          questionCount++;

          if (qq.asset) {
            insert('question_assets', {
              id: q(assetId), question_id: q(qId), part_id: 'null', kind: q('diagram'), storage_provider: q('supabase'),
              storage_path: q(`question-assets/sample/${assetId}.png`), mime_type: q('image/png'), width: '800', height: '520',
              alt_text: q('Right-angled triangle ABC with the right angle at B'), source_document_id: q(qpId), page_number: n(2 + qi * 3),
              bbox: q('{72,140,420,380}'), sha256: q(sha256(`asset:${assetId}`)),
            });
          }

          const writeParts = (parts, parentId, prefix, depth) => {
            parts.forEach((p, pi) => {
              const pid = uuid(`part:${qId}:${prefix}(${p.label})`);
              const display = `${prefix}(${p.label})`;
              insert('question_parts', {
                id: q(pid), question_id: q(qId), parent_part_id: q(parentId), label: q(p.label), display_label: q(display),
                sort_order: n(pi + 1), content: j(doc(...p.blocks)), marks: p.children ? 'null' : n(p.marks),
                type_id: q(uuid(`qt:${p.children ? 'structured' : p.type}`)), difficulty_level_id: 'null',
                answer_space: p.children ? 'null' : j({ kind: 'lines', lines: Math.max(1, p.marks) }),
                page_number: n(2 + qi * 3 + Math.min(depth, 2)), selectable_alone: b(p.selectableAlone),
              });
              insert('question_part_topics', { part_id: q(pid), syllabus_node_id: q(primaryNode), is_primary: 'true', confidence: '1.000', source: q('admin') });
              if (p.extraTopic) {
                const extra = templateNode[`${syl.key}:${verKey}:${p.extraTopic}`];
                if (extra && extra !== primaryNode) insert('question_part_topics', { part_id: q(pid), syllabus_node_id: q(extra), is_primary: 'false', confidence: '0.900', source: q('admin') });
              }
              if (p.children) {
                writeParts(p.children, pid, display, depth + 1);
              } else {
                const a = p.answer;
                insert('answers', {
                  id: q(uuid(`ans:${pid}`)), part_id: q(pid), answer_type: q(a.kind),
                  content: j(doc(para(a.kind === 'mcq_key' ? t(a.tex) : m(a.tex)))), value_text: q(a.valueText), source: q('mark_scheme'),
                });
                insert('mark_schemes', {
                  id: q(uuid(`ms:${pid}`)), question_id: q(qId), part_id: q(pid), source_document_id: q(msId), page_number: n(2 + qi),
                  content: j(doc(para('Answer: ', a.kind === 'mcq_key' ? t(a.tex) : m(a.tex)), ...p.points.map(([code, txt]) => para(t(`${code}: `), /[\\^]/.test(txt) ? m(txt) : t(txt))))),
                  marks: n(p.marks), mark_points: j(p.points.map(([code, txt]) => ({ code, text: txt }))), guidance: 'null', status: q('approved'),
                });
              }
            });
          };
          writeParts(qq.parts, null, qNum, 0);

          // question-level extras
          const aoKey = qq.diff === 'hard' && syl.aos.length > 1 ? syl.aos[1][0] : syl.aos[0][0];
          insert('question_assessment_objectives', { question_id: q(qId), assessment_objective_id: q(uuid(`ao:${syl.key}:${verKey}:${aoKey}`)) });
          insert('question_learning_objectives', { question_id: q(qId), learning_objective_id: q(uuid(`lo:${syl.key}:${verKey}:${qq.tplInfo.code}`)) });
          if (['calculation', 'data_response'].includes(qq.type)) insert('question_tags', { question_id: q(qId), tag_id: q(uuid('tag:calculator')) });
          if (qq.parts.length >= 3) insert('question_tags', { question_id: q(qId), tag_id: q(uuid('tag:multi-step')) });
          // questions set under the 2020–2022 version were reviewed as still valid for 2023–2025
          if (verKey === 'v1') {
            insert('question_syllabus_validity', { question_id: q(qId), syllabus_version_id: q(uuid(`ver:${syl.key}:v2`)), status: q('valid'), decided_at: q(verifiedAt) });
          }
        });
      }
    }
  }
}

// a few questions still in the review queue (not approved, licence unknown): never offered to users
emit('');
emit('-- questions still awaiting review (not approved; licence unknown)');
for (let i = 1; i <= 3; i++) {
  const syl = syllabuses[(i - 1) % 2];
  const verId = uuid(`ver:${syl.key}:v2`);
  const docName = `${syl.code}_inbox_scan_${i}_sample.pdf`;
  const docId = uuid(`doc:inbox:${i}`);
  insert('source_documents', {
    id: q(docId), kind: q('question_paper'), exam_paper_id: 'null', storage_provider: q('gdrive'),
    external_file_id: q(`fake-drive-${fakeHex(docName, 24)}`), external_folder_id: q('fake-folder-inbox'),
    file_name: q(docName), mime_type: q('application/pdf'), size_bytes: n(90000 + i), page_count: '4',
    sha256: q(sha256(`file:${docName}`)), licence_status: q('unknown'), provenance: j(SAMPLE), ingestion_status: q('needs_review'),
  });
  const qId = uuid(`q:inbox:${i}`);
  const tpl = syl.key === 'cie-0580' ? 'linear' : 'ohm';
  const built = T[tpl]('medium');
  insert('questions', {
    id: q(qId), exam_paper_id: 'null', source_document_id: q(docId), syllabus_version_id: q(verId), question_number: q(String(i)),
    stem: 'null', primary_type_id: q(uuid(`qt:${built.type}`)), difficulty_level_id: q(uuid('dl:medium')), status: q('needs_review'),
    licence_status: q('unknown'), provenance: j(SAMPLE), extraction_confidence: '0.640',
  });
  built.parts.forEach((p, pi) => {
    const pid = uuid(`part:${qId}:${p.label}`);
    insert('question_parts', {
      id: q(pid), question_id: q(qId), parent_part_id: 'null', label: q(p.label), display_label: q(`${i}(${p.label})`), sort_order: n(pi + 1),
      content: j(doc(...p.blocks)), marks: n(p.marks), type_id: q(uuid(`qt:${p.type}`)),
    });
    insert('question_part_topics', { part_id: q(pid), syllabus_node_id: q(templateNode[`${syl.key}:v2:${tpl}`]), is_primary: 'true', confidence: '0.550', source: q('classifier') });
  });
  insert('review_items', {
    id: q(uuid(`review:${i}`)), entity_type: q('question'), entity_id: q(qId), reason: q(i === 3 ? 'classification_uncertain' : 'low_confidence_boundary'),
    confidence: '0.640', details: j({ note: 'sample review item' }), status: q('open'),
  });
}

emit('');
emit('commit;');
emit(`-- ${questionCount} approved sample questions`);

writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${OUT}: ${questionCount} approved questions, ${out.length} lines`);
