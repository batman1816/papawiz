/**
 * Just enough CCITT Group 4 (T.6) decoding to look at our own crop pictures (tools/ingest/crop.py writes
 * them with img2pdf). The result is not a bitmap but the black runs of every row, which is all that
 * compact.ts needs. Returns null for anything it cannot read, so the caller leaves the picture alone.
 */

/** Black runs of one row as [start0, end0, start1, end1, ...], ends exclusive. */
export type Row = number[];

// "length:code" lists of the T.4 run-length codes, in run order 0..63 then make-up codes 64, 128, ...
const WHITE_TERM =
  "00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100";
const WHITE_MAKEUP =
  "11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011";
const BLACK_TERM =
  "0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111";
const BLACK_MAKEUP =
  "0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101";
// Make-up codes 1792..2560, shared by both colours.
const SHARED_MAKEUP =
  "00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111";

function table(term: string, makeup: string): Map<string, number> {
  const t = new Map<string, number>();
  term.split(" ").forEach((c, i) => t.set(c, i));
  makeup.split(" ").forEach((c, i) => t.set(c, (i + 1) * 64));
  SHARED_MAKEUP.split(" ").forEach((c, i) => t.set(c, 1792 + i * 64));
  return t;
}

const WHITE = table(WHITE_TERM, WHITE_MAKEUP);
const BLACK = table(BLACK_TERM, BLACK_MAKEUP);

// 2D mode codes.
const PASS = 100;
const HORIZONTAL = 101;
const MODES = new Map<string, number>([
  ["1", 0], ["011", 1], ["000011", 2], ["0000011", 3], ["010", -1], ["000010", -2], ["0000010", -3], ["0001", PASS], ["001", HORIZONTAL],
]);

export function decodeG4(data: Uint8Array, columns: number, rows: number): Row[] | null {
  if (!(columns > 0 && columns <= 10_000 && rows > 0 && rows <= 20_000)) return null;
  let pos = 0;
  const end = data.length * 8;
  const read = (map: Map<string, number>, max: number): number | null => {
    let code = "";
    while (code.length < max && pos < end) {
      code += (data[pos >> 3]! >> (7 - (pos & 7))) & 1 ? "1" : "0";
      pos++;
      const v = map.get(code);
      if (v !== undefined) return v;
    }
    return null;
  };
  const runLength = (map: Map<string, number>): number | null => {
    let total = 0;
    for (;;) {
      const n = read(map, 13);
      if (n === null) return null;
      total += n;
      if (n < 64) return total;
      if (total > columns) return null;
    }
  };

  const out: Row[] = [];
  let ref: number[] = []; // changing elements of the row above (the first row's reference is all white)
  for (let y = 0; y < rows; y++) {
    const cur: number[] = [];
    let a0 = -1;
    let black = false;
    let b = 0; // index into ref
    while (a0 < columns) {
      const mode = read(MODES, 7);
      if (mode === null) return null;
      // b1: first change on the reference row right of a0 to the colour opposite a0's
      while (b > 0 && ref[b - 1]! > a0) b--;
      while (b < ref.length && (ref[b]! <= a0 || (b & 1) !== (black ? 1 : 0))) b++;
      const b1 = b < ref.length ? ref[b]! : columns;
      const b2 = b + 1 < ref.length ? ref[b + 1]! : columns;
      if (mode === PASS) {
        a0 = b2;
      } else if (mode === HORIZONTAL) {
        const first = runLength(black ? BLACK : WHITE);
        const second = runLength(black ? WHITE : BLACK);
        if (first === null || second === null) return null;
        const a1 = Math.max(0, a0) + first;
        const a2 = a1 + second;
        if (a2 > columns || (a2 <= a0 && a2 < columns)) return null;
        cur.push(a1, a2);
        a0 = a2;
      } else {
        const a1 = b1 + mode;
        if (a1 < 0 || a1 > columns || a1 < a0) return null;
        cur.push(a1);
        a0 = a1;
        black = !black;
      }
    }
    while (cur.length && cur[cur.length - 1]! >= columns) cur.pop();
    ref = cur.slice();
    if (cur.length & 1) cur.push(columns);
    out.push(cur);
  }
  return out;
}
