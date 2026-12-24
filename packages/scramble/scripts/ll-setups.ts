// Builds src/ll-setups.ts: short scrambles for the last-layer drills on the real cube.
//
//   node --import ../algs/scripts/resolve.mjs scripts/ll-setups.ts [maxTail]
//
// Every sequence of outer face turns (U D L R F B, no slices, wide turns or rotations) of
// at most 6 + maxTail turns that leaves the first two layers solved is found by meeting
// in the middle: the sequences of up to 6 turns are kept by where they leave the twelve
// F2L pieces, and every sequence of up to maxTail turns is walked against them. A head X
// and a tail Y that leave the F2L pieces in the same places make X · Y⁻¹, which brings
// them all home. Each such sequence is read as a last layer and filed under its PLL,
// OLL and COLL case. None begins or ends with a U turn: those are the drill's AUF, added
// at random when a scramble is drawn (training.ts).
import { writeFileSync } from "node:fs";
import { COLL } from "../../algs/src/data/coll";
import { OH_OLL } from "../../algs/src/data/oh-oll";
import { OH_OLL_RIGHT } from "../../algs/src/data/oh-oll-right";
import { OH_PLL } from "../../algs/src/data/oh-pll";
import { OH_PLL_RIGHT } from "../../algs/src/data/oh-pll-right";
import { OLL } from "../../algs/src/data/oll";
import { PLL } from "../../algs/src/data/pll";
import { kpuzzle333 } from "../src/cubing";
import {
  collKey,
  isCollState,
  isOriented,
  type LastLayer,
  ollKey,
  pllKey,
} from "../src/last-layer";

const HEAD = 6;
const TAIL = Number(process.argv[2] ?? 7);
/** Setups kept per case: enough that a scramble does not give its case away. */
const KEEP = 12;

const kpuzzle = await kpuzzle333();
// U L F R B D: opposite pairs U–D, L–R, F–B.
const FACES = ["U", "L", "F", "R", "B", "D"] as const;
const OPPOSITE = [5, 3, 4, 1, 2, 0];
const AMOUNTS = ["", "2", "'"] as const;
const NAMES = FACES.flatMap((f) => AMOUNTS.map((a) => f + a));
type Orbit = { permutation: number[]; orientationDelta: number[] };
const moves = NAMES.map((name) => {
  const data = kpuzzle.moveToTransformation(name)
    .transformationData as unknown as {
    EDGES: Orbit;
    CORNERS: Orbit;
  };
  return { edges: data.EDGES, corners: data.CORNERS };
});

// Where a piece goes: a place and twist packed as place · n + twist. In cubing's
// transformation, place i takes the piece from place permutation[i].
function locTable(
  orbit: (m: (typeof moves)[number]) => Orbit,
  places: number,
  n: number,
) {
  const table = new Uint8Array(18 * places * n);
  moves.forEach((move, m) => {
    const { permutation, orientationDelta } = orbit(move);
    for (let i = 0; i < places; i++) {
      const from = permutation[i] as number;
      for (let o = 0; o < n; o++)
        table[(m * places + from) * n + o] =
          i * n + ((o + (orientationDelta[i] as number)) % n);
    }
  });
  return table;
}
const EDGE = locTable((m) => m.edges, 12, 2);
const CORNER = locTable((m) => m.corners, 8, 3);
const F2L_EDGES = [4, 5, 6, 7, 8, 9, 10, 11];
const F2L_CORNERS = [4, 5, 6, 7];

type Loc = Uint8Array; // 8 edge locations, then 4 corner locations
const solvedLoc = (): Loc =>
  Uint8Array.from([
    ...F2L_EDGES.map((p) => p * 2),
    ...F2L_CORNERS.map((p) => p * 3),
  ]);
function step(from: Loc, to: Loc, m: number) {
  for (let k = 0; k < 8; k++)
    to[k] = EDGE[m * 24 + (from[k] as number)] as number;
  for (let k = 8; k < 12; k++)
    to[k] = CORNER[m * 24 + (from[k] as number)] as number;
}
const hiOf = (l: Loc) =>
  (l[8] as number) |
  ((l[9] as number) << 5) |
  ((l[10] as number) << 10) |
  ((l[11] as number) << 15) |
  ((l[0] as number) << 20) |
  ((l[1] as number) << 25);
const loOf = (l: Loc) =>
  (l[2] as number) |
  ((l[3] as number) << 5) |
  ((l[4] as number) << 10) |
  ((l[5] as number) << 15) |
  ((l[6] as number) << 20) |
  ((l[7] as number) << 25);

// The heads: an open-addressed table of (hi, lo) → sequence, a sequence as base-18 digits
// with its length in the top bits.
const BITS = 24;
const SIZE = 1 << BITS;
const MASK = SIZE - 1;
const EMPTY = 0xffffffff;
const keyHi = new Uint32Array(SIZE).fill(EMPTY);
const keyLo = new Uint32Array(SIZE);
const seqOf = new Uint32Array(SIZE);
const slot = (hi: number, lo: number) =>
  ((Math.imul(hi, 0x9e3779b1) ^ Math.imul(lo, 0x85ebca77)) >>> (32 - BITS)) &
  MASK;
let stored = 0;
function store(hi: number, lo: number, code: number) {
  let s = slot(hi, lo);
  while (keyHi[s] !== EMPTY) s = (s + 1) & MASK;
  keyHi[s] = hi;
  keyLo[s] = lo;
  seqOf[s] = code;
  stored++;
}

// Canonical order: never a face twice running, and of two opposite faces running, the
// lower first (heads) or the higher first (tails, which are read backwards).
const stack = Array.from({ length: 16 }, () => new Uint8Array(12));
const path: number[] = [];
function walk(
  depth: number,
  max: number,
  lastFace: number,
  ascending: boolean,
  visit: (loc: Loc, depth: number) => void,
) {
  const loc = stack[depth] as Loc;
  visit(loc, depth);
  if (depth === max) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (
      lastFace >= 0 &&
      OPPOSITE[lastFace] === face &&
      (ascending ? face < lastFace : face > lastFace)
    )
      continue;
    step(loc, stack[depth + 1] as Loc, m);
    path[depth] = m;
    walk(depth + 1, max, face, ascending, visit);
  }
}
const encode = (depth: number) => {
  let code = 0;
  for (let k = 0; k < depth; k++) code = code * 18 + (path[k] as number);
  return code + depth * 18 ** HEAD;
};
const decode = (code: number) => {
  const depth = Math.floor(code / 18 ** HEAD);
  let rest = code % 18 ** HEAD;
  const out: number[] = [];
  for (let k = 0; k < depth; k++) {
    out.unshift(rest % 18);
    rest = Math.floor(rest / 18);
  }
  return out;
};

console.time("heads");
(stack[0] as Loc).set(solvedLoc());
walk(0, HEAD, -1, true, (loc, depth) =>
  store(hiOf(loc), loLoc(loc), encode(depth)),
);
function loLoc(l: Loc) {
  return loOf(l);
}
console.timeEnd("heads");
console.log("heads stored", stored);

const inverseMove = (m: number) => m - (m % 3) + (2 - (m % 3));
const found = new Set<string>();
console.time("tails");
walk(0, TAIL, -1, false, (loc, depth) => {
  const hi = hiOf(loc);
  const lo = loOf(loc);
  for (let s = slot(hi, lo); keyHi[s] !== EMPTY; s = (s + 1) & MASK) {
    if (keyHi[s] !== hi || keyLo[s] !== lo) continue;
    const head = decode(seqOf[s] as number);
    if (head.length !== HEAD && depth !== 0) continue;
    const tail: number[] = [];
    for (let k = depth - 1; k >= 0; k--)
      tail.push(inverseMove(path[k] as number));
    const all = [...head, ...tail];
    if (all.length === 0) continue;
    if (head.length > 0 && tail.length > 0) {
      const a = ((head[head.length - 1] as number) / 3) | 0;
      const b = ((tail[0] as number) / 3) | 0;
      if (a === b || (OPPOSITE[a] === b && b < a)) continue;
    }
    // A U turn at either end is the drill's AUF.
    if ((all[0] as number) < 3 || (all[all.length - 1] as number) < 3) continue;
    found.add(all.map((m) => NAMES[m]).join(" "));
  }
});
console.timeEnd("tails");
console.log("sequences keeping F2L", found.size);

// Read each sequence's last layer by playing it on cubing's own model.
const solved = kpuzzle.defaultPattern();
const byCase = new Map<string, string[]>();
const file = (id: string, alg: string) => {
  const list = byCase.get(id) ?? [];
  list.push(alg);
  byCase.set(id, list);
};
for (const alg of found) {
  const data = solved.applyAlg(alg).patternData as unknown as {
    EDGES: { pieces: number[]; orientation: number[] };
    CORNERS: { pieces: number[]; orientation: number[] };
  };
  for (let p = 4; p < 12; p++)
    if (data.EDGES.pieces[p] !== p || data.EDGES.orientation[p] !== 0)
      throw new Error(`F2L broken by ${alg}`);
  for (let p = 4; p < 8; p++)
    if (data.CORNERS.pieces[p] !== p || data.CORNERS.orientation[p] !== 0)
      throw new Error(`F2L broken by ${alg}`);
  const state: LastLayer = {
    ep: data.EDGES.pieces.slice(0, 4),
    eo: data.EDGES.orientation.slice(0, 4),
    cp: data.CORNERS.pieces.slice(0, 4),
    co: data.CORNERS.orientation.slice(0, 4),
  };
  file(`oll-${ollKey(state)}`, alg);
  if (isOriented(state)) file(`pll-${pllKey(state)}`, alg);
  if (isCollState(state)) file(`coll-${collKey(state)}`, alg);
}

// The person's algorithms as written, inverted: a scramble never simply undoes one.
const invert = (alg: string) =>
  alg
    .trim()
    .split(/\s+/)
    .reverse()
    .map((t) =>
      t.endsWith("'") ? t.slice(0, -1) : t.endsWith("2") ? t : `${t}'`,
    )
    .join(" ");
const trimU = (alg: string) =>
  alg.replace(/^(U2?'? )+/, "").replace(/( U2?'?)+$/, "");
const plain = /^([ULFRBD](2|')? ?)+$/;
const sets = [
  ["pll", PLL],
  ["oll", OLL],
  ["coll", COLL],
  ["pll", OH_PLL],
  ["pll", OH_PLL_RIGHT],
  ["oll", OH_OLL],
  ["oll", OH_OLL_RIGHT],
] as const;
const banned = new Set<string>();
const wanted = new Map<string, string>();
for (const [kind, cases] of sets)
  for (const c of cases) {
    const id = `${kind}-${c.id.slice(c.id.lastIndexOf("-") + 1)}`;
    wanted.set(id, c.label);
    // A rotated writing can replace a plain one in the list. Keep the
    // inverse of the plain spelling out of the drill as well.
    for (const a of [...c.algs, ...(c.retiredAlgs ?? [])])
      for (const word of [a.moves, ...(a.aliases ?? [])]) {
        const moves = word.replaceAll("2'", "2").trim();
        if (plain.test(moves)) banned.add(trimU(invert(moves)));
      }
  }

// The shortest, the easier turns first (B and D turns are the awkward ones), spread
// over different openings; a fixed order, so the file only changes when the search does.
const awkward = (alg: string) => (alg.match(/[BD]/g) ?? []).length;
const length = (alg: string) => alg.split(" ").length;
const out: Record<string, string[]> = {};
const report: string[] = [];
for (const [id, label] of [...wanted].sort()) {
  const list = (byCase.get(id) ?? []).filter((a) => !banned.has(a));
  if (list.length === 0) {
    report.push(`${id} ${label}: none`);
    continue;
  }
  list.sort(
    (a, b) =>
      length(a) - length(b) || awkward(a) - awkward(b) || (a < b ? -1 : 1),
  );
  const shortest = length(list[0] as string);
  // Up to 12 turns, so the scramble with both AUFs stays within 14; a case whose
  // shortest is longer keeps only its shortest.
  const near = list.filter((a) => length(a) <= Math.max(12, shortest));
  const picked: string[] = [];
  const openings = new Set<string>();
  for (const a of near) {
    const opening = a.split(" ").slice(0, 2).join(" ");
    if (openings.has(opening)) continue;
    openings.add(opening);
    picked.push(a);
    if (picked.length === KEEP) break;
  }
  for (const a of near) {
    if (picked.length === KEEP) break;
    if (!picked.includes(a)) picked.push(a);
  }
  out[id] = picked;
  report.push(
    `${id} ${label}: ${picked.length} of ${list.length}, ${Math.min(...picked.map(length))}–${Math.max(...picked.map(length))} turns`,
  );
}
console.log(report.join("\n"));

const body = Object.entries(out)
  .map(
    ([id, list]) =>
      `  "${id}": [\n${list.map((a) => `    "${a}",`).join("\n")}\n  ],`,
  )
  .join("\n");
writeFileSync(
  new URL("../src/ll-setups.ts", import.meta.url),
  `// Generated by scripts/ll-setups.ts (outer face turns, at most ${HEAD + TAIL}). Do not edit.
// Per PLL, OLL and COLL case: the shortest outer-turn sequences found that leave the first
// two layers solved and bring the case up, none beginning or ending with U.
// Short positions for the checks and the test states; the app gives random scrambles.
export const LL_SETUPS: Readonly<Record<string, readonly string[]>> = {
${body}
};
`,
);
