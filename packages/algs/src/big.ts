import { type CubeState, cubeState } from "@cubehaus/cube";
import type { BigSetId } from "./big-picture";

/**
 * The 4×4 and 5×5 cases, read from our own sticker model (`cubeState`). Test and build
 * time only.
 *
 * A case is what its stickers show, not what an algorithm is said to do: each reader below
 * takes a cube and says which case of a set it is, or that it is none. An algorithm
 * belongs to the case its inverse makes on a solved cube, and it is checked forward too:
 * from the case as drawn, after the U turn it needs, the set's goal must hold.
 *
 * - Parity (4×4): the last layer over three solved layers, every pair of edge pieces
 *   joined. OLL parity is one pair turned over; a PLL parity case is the top all one
 *   colour with its corners and edge pairs in an arrangement no 3×3 can have (22 of them
 *   up to U turns before and after, counted in big.test.ts).
 * - Last two centres: the other four centres solved, and the top and front centres mixed
 *   with every wrong piece of the front one in its right-hand column, where `Rw` takes it.
 * - Last two edges: centres solved, ten edges joined and the last two at the top's front
 *   and back. Corners, and where the joined edges are, say nothing.
 *
 * Notation is the WCA's: `Rw` two layers, `3Rw` three, `2R` the second layer alone, and
 * x, y, z. A lowercase letter is not used: the sources disagree on what it means.
 */

const SIDES = ["F", "R", "B", "L"] as const;
type Side = (typeof SIDES)[number];
const AUF = ["", "U", "U2", "U'"] as const;
export const ROTATIONS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);

export function invert(alg: string): string {
  return alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .reverse()
    .map((turn) =>
      turn.endsWith("'")
        ? turn.slice(0, -1)
        : turn.endsWith("2")
          ? turn
          : `${turn}'`,
    )
    .join(" ");
}

const TURN = /^(?:[2-9]?[URFDLB]|[2-9]?[URFDLB]w|[xyz])[2]?'?$/;

/** The algorithm in the notation shipped, or null when a turn is not in it. */
export function wca(alg: string): string | null {
  const turns = alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((turn) => turn.replace("2'", "2"));
  return turns.every((turn) => TURN.test(turn)) ? turns.join(" ") : null;
}

const row = (face: readonly string[], n: number, r: number) =>
  face.slice(r * n, r * n + n);
const uniform = (cells: readonly string[]) =>
  cells.every((cell) => cell === cells[0]);

/** The centre cells of a face, row by row. */
function centre(face: readonly string[], n: number): string[] {
  const out: string[] = [];
  for (let r = 1; r < n - 1; r++)
    for (let c = 1; c < n - 1; c++) out.push(face[r * n + c] as string);
  return out;
}

const FACES = ["U", "L", "F", "R", "B", "D"] as const;
const centresWhole = (s: CubeState, n: number) =>
  FACES.every((f) => uniform(centre(s[f], n)));
const centresHome = (s: CubeState, n: number) =>
  FACES.every((f) => centre(s[f], n).every((cell) => cell === f));

/**
 * The twelve edges, each as its inner stickers on its two faces, aligned piece by piece
 * (the stickers at one index belong to one piece).
 */
export function edges(
  s: CubeState,
  n: number,
): Record<string, [string[], string[]]> {
  const inner = (cells: string[]) => cells.slice(1, n - 1);
  const r = (f: readonly string[], i: number, back = false) => {
    const cells = inner(row(f, n, i) as string[]);
    return back ? cells.reverse() : cells;
  };
  const c = (f: readonly string[], i: number, back = false) => {
    const cells: string[] = [];
    for (let k = 1; k < n - 1; k++) cells.push(f[k * n + i] as string);
    return back ? cells.reverse() : cells;
  };
  const { U, D, F, B, L, R } = s;
  return {
    UF: [r(U, n - 1), r(F, 0)],
    UB: [r(U, 0), r(B, 0, true)],
    UR: [c(U, n - 1), r(R, 0, true)],
    UL: [c(U, 0), r(L, 0)],
    DF: [r(D, 0), r(F, n - 1)],
    DB: [r(D, n - 1), r(B, n - 1, true)],
    DR: [c(D, n - 1), r(R, n - 1)],
    DL: [c(D, 0), r(L, n - 1, true)],
    FR: [c(F, n - 1), c(R, 0)],
    FL: [c(F, 0), c(L, n - 1)],
    BR: [c(B, 0), c(R, n - 1)],
    BL: [c(B, n - 1), c(L, 0)],
  };
}
const joined = ([a, b]: [string[], string[]]) => uniform(a) && uniform(b);

/** The three layers under the top one solved, and every centre home. */
function lowerSolved(s: CubeState, n: number): boolean {
  if (!s.D.every((cell) => cell === "D")) return false;
  return SIDES.every((side) => s[side].slice(n).every((cell) => cell === side));
}

/** A case as its reader saw it: its class, and the picture as this cube shows it. */
export type Seen = { key: string; picture: string };

/** A `top` picture of the cube: U, then the top row of each side. */
const topPicture = (s: CubeState, n: number) =>
  [s.U, ...SIDES.map((side) => row(s[side], n, 0))]
    .map((cells) => cells.join(""))
    .join("");

const RING: readonly string[] = ["F", "L", "B", "R"];
const recoloured = (text: string, k: number) =>
  [...text]
    .map((c) => {
      const at = RING.indexOf(c);
      return at < 0 ? c : (RING[(at + k) % 4] as string);
    })
    .join("");

const sign = (perm: readonly number[]) => {
  let odd = false;
  for (let i = 0; i < perm.length; i++)
    for (let j = i + 1; j < perm.length; j++)
      if ((perm[i] as number) > (perm[j] as number)) odd = !odd;
  return odd;
};

/** Where each top edge pair's two top stickers are on a 4×4, by the side it lies on. */
const TOP_PAIRS: Record<Side, [number, number]> = {
  F: [13, 14],
  R: [7, 11],
  B: [1, 2],
  L: [4, 8],
};

/** The top edge pairs joined, and how many show a side colour on top. */
function turnedOver(s: CubeState): Side[] | null {
  const n = 4;
  const out: Side[] = [];
  for (const side of SIDES) {
    const [a, b] = TOP_PAIRS[side];
    const cells = row(s[side], n, 0);
    if (s.U[a] !== s.U[b] || cells[1] !== cells[2]) return null;
    if (s.U[a] !== "U") out.push(side);
  }
  return out;
}

/**
 * A 4×4 parity case, over three solved layers with every top edge pair joined.
 *
 * - `flip`, OLL parity: one edge pair shows a side colour on top, the other three the top
 *   colour. The corners say nothing (the usual algorithm, written in wide turns, moves and
 *   twists two of them, which the OLL after it sets right), so the picture draws the
 *   edges alone.
 * - A PLL parity case: the top one colour, and the corners' and edge pairs' places an odd
 *   number of swaps apart, which no 3×3 can show.
 */
export function seenParity(s: CubeState): Seen | null {
  const n = 4;
  if (!lowerSolved(s, n) || !centresHome(s, n)) return null;
  const over = turnedOver(s);
  if (!over) return null;
  const rows = SIDES.map((side) => row(s[side], n, 0));
  if (over.length === 1) {
    const side = over[0] as Side;
    const cells = Array.from({ length: n * n + 4 * n }, (_, i) =>
      i < n * n ? "U" : "x",
    );
    // The corners say nothing: the algorithm twists two of them.
    for (const at of [...TOP_PAIRS[side], 0, n - 1, n * n - n, n * n - 1])
      cells[at] = "x";
    const from = n * n + SIDES.indexOf(side) * n;
    cells[from + 1] = "U";
    cells[from + 2] = "U";
    return { key: "flip", picture: cells.join("") };
  }
  if (over.length > 0 || s.U.some((cell) => cell !== "U")) return null;
  const ring = rows.map((cells) => cells.join("")).join("");
  if ([...ring].some((cell) => !RING.includes(cell))) return null;
  const home = (side: string) => SIDES.indexOf(side as Side);
  const edgePlaces = rows.map((cells) => home(cells[1] as string));
  const cornerPlaces = rows.map((cells, i) => {
    const next = rows[(i + 1) % 4] as string[];
    const a = home(cells[3] as string);
    return (home(next[0] as string) - a + 4) % 4 === 1 ? a : -1;
  });
  if (cornerPlaces.includes(-1)) return null;
  if (new Set(edgePlaces).size < 4 || new Set(cornerPlaces).size < 4)
    return null;
  if (sign(edgePlaces) === sign(cornerPlaces)) return null;
  return { key: ringKey(ring), picture: topPicture(s, n) };
}

/** A PLL parity class: its side stickers at the best of four turns in four colourings. */
function ringKey(ring: string): string {
  const n = 4;
  let key = "";
  for (let shift = 0; shift < 4; shift++) {
    const moved = ring.slice(shift * n) + ring.slice(0, shift * n);
    for (let k = 0; k < 4; k++) {
      const text = recoloured(moved, k);
      if (key === "" || text < key) key = text;
    }
  }
  return key;
}

/**
 * Every PLL parity class, counted without a cube: each way to place four corners and four
 * edge pairs an odd number of swaps apart, as its ring of side stickers.
 */
export function parityClasses(): string[] {
  const perms = (items: number[]): number[][] =>
    items.length <= 1
      ? [items]
      : items.flatMap((item, i) =>
          perms([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
            item,
            ...rest,
          ]),
        );
  const keys = new Set<string>();
  for (const corners of perms([0, 1, 2, 3]))
    for (const pairs of perms([0, 1, 2, 3])) {
      if (sign(corners) === sign(pairs)) continue;
      // Side i's row: the corner before it shows its second colour, the pair its own,
      // the corner after it its first.
      let ring = "";
      for (let i = 0; i < 4; i++) {
        const before = corners[(i + 3) % 4] as number;
        const after = corners[i] as number;
        const pair = SIDES[pairs[i] as number] as string;
        ring += `${SIDES[(before + 1) % 4]}${pair}${pair}${SIDES[after]}`;
      }
      keys.add(ringKey(ring));
    }
  return [...keys].sort();
}

const turnGrid = (cells: readonly string[], m: number) => {
  const out: string[] = [];
  for (let r = 0; r < m; r++)
    for (let c = 0; c < m; c++) out.push(cells[(m - 1 - c) * m + r] as string);
  return out;
};

/** The key of a last-two-centres state: its top centre at the best of four turns. */
function centresKey(
  top: readonly string[],
  front: readonly string[],
  m: number,
) {
  let best = "";
  let cells = [...top];
  for (let k = 0; k < 4; k++) {
    const text = cells.join("");
    if (best === "" || text < best) best = text;
    cells = turnGrid(cells, m);
  }
  return `${best}-${front.join("")}`;
}

/**
 * A last-two-centres case: the top and front centres hold each other's colours and the
 * other four are whole. Its class is the same up to a U turn before; the front centre is
 * read as it stands.
 */
export function seenCentres(s: CubeState, n: number): Seen | null {
  for (const f of ["L", "R", "B", "D"] as const)
    if (!centre(s[f], n).every((cell) => cell === f)) return null;
  const top = centre(s.U, n);
  const front = centre(s.F, n);
  const mixed = [...top, ...front];
  if (!mixed.every((cell) => cell === "U" || cell === "F")) return null;
  if (top.every((cell) => cell === "U")) return null;
  const only = (face: readonly string[]) =>
    face
      .map((cell, i) => {
        const r = Math.floor(i / n);
        const c = i % n;
        return r > 0 && r < n - 1 && c > 0 && c < n - 1 ? cell : "x";
      })
      .join("");
  return {
    key: centresKey(top, front, n - 2),
    picture: only(s.U) + only(s.F),
  };
}

/**
 * Every last-two-centres case of the set: the front centre's wrong pieces all in its
 * right-hand column, as many of each kind (corner or side of the centre) wrong on top,
 * anywhere there. Each as the top and front centres, row by row.
 */
export function centreCases(n: number): { key: string; wrong: number }[] {
  const m = n - 2;
  const kind = (i: number) => {
    const r = Math.floor(i / m);
    const c = i % m;
    const edge = (v: number) => v === 0 || v === m - 1;
    return edge(r) && edge(c) ? "corner" : edge(r) || edge(c) ? "side" : "mid";
  };
  const cells = Array.from({ length: m * m }, (_, i) => i).filter(
    (i) => kind(i) !== "mid",
  );
  const column = cells.filter((i) => i % m === m - 1);
  const subsets = <T>(items: readonly T[]): T[][] =>
    items.reduce<T[][]>(
      (all, item) => all.concat(all.map((set) => [...set, item])),
      [[]],
    );
  const count = (set: readonly number[], k: string) =>
    set.filter((i) => kind(i) === k).length;
  const seen = new Map<string, number>();
  for (const front of subsets(column)) {
    if (front.length === 0) continue;
    for (const top of subsets(cells)) {
      if (
        count(top, "corner") !== count(front, "corner") ||
        count(top, "side") !== count(front, "side")
      )
        continue;
      const grid = (set: readonly number[], own: string, other: string) =>
        Array.from({ length: m * m }, (_, i) =>
          set.includes(i) ? other : own,
        );
      seen.set(
        centresKey(grid(top, "U", "F"), grid(front, "F", "U"), m),
        front.length,
      );
    }
  }
  return [...seen]
    .map(([key, wrong]) => ({ key, wrong }))
    .sort((a, b) => a.wrong - b.wrong || (a.key < b.key ? 1 : -1));
}

/** One edge place's pieces, each as its top sticker and its side sticker. */
type Slot = [string, string][];
type TwoEdges = { front: Slot; back: Slot };

/**
 * The last two edges with their colours named by what they are: the edge whose middle
 * piece is in front (4×4: whose piece is at the front left) is `a` on top and `b` on its
 * side, the other `c` and `d`. Null when the pieces are not two edges' pieces.
 */
function named({ front, back }: TwoEdges): string | null {
  const places = [...front, ...back];
  const mid = Math.floor(front.length / 2);
  const odd = front.length % 2 === 1;
  const first = (odd ? front[mid] : front[0]) as [string, string];
  const pair = (p: [string, string]) => [...p].sort().join("");
  const second = odd
    ? (back[mid] as [string, string])
    : places.find((p) => pair(p) !== pair(first));
  if (!second || pair(second) === pair(first)) return null;
  const letters: string[] = [];
  for (const [top, side] of places) {
    const own = pair([top, side]);
    if (own === pair(first)) letters.push(top === first[0] ? "ab" : "ba");
    else if (own === pair(second))
      letters.push(top === second[0] ? "cd" : "dc");
    else return null;
  }
  const half = front.length;
  const text = (from: number, i: 0 | 1) =>
    letters
      .slice(from, from + half)
      .map((l) => l[i])
      .join("");
  return `${text(0, 0)}${text(0, 1)}${text(half, 0)}${text(half, 1)}`;
}

const reversed = (slot: Slot): Slot => [...slot].reverse();
/** The same two edges with the cube turned half round (y2): front and back trade. */
const halfTurned = (e: TwoEdges): TwoEdges => ({
  front: reversed(e.back),
  back: reversed(e.front),
});
/** An edge place with its whole content turned over, as one piece would be. */
const over = (slot: Slot): Slot =>
  reversed(slot).map(([top, side]) => [side, top]);

const best = (keys: (string | null)[]) =>
  keys.filter((k): k is string => k !== null).sort()[0] ?? null;

/** The class of two edges: the same from the front and from the back. */
const edgesKey = (e: TwoEdges) => best([named(e), named(halfTurned(e))]);

/**
 * The class up to turning either place's content over as well: how cubers count the last
 * two edges (13 on a 5×5), since an edge can be put in its place either way up.
 */
export function edgesKind(e: TwoEdges): string | null {
  return best(
    [e, { ...e, front: over(e.front) }]
      .flatMap((x) => [x, { ...x, back: over(x.back) }])
      .map(edgesKey),
  );
}

const SOLVED_EDGES = (n: number): TwoEdges => ({
  front: Array.from({ length: n - 2 }, () => ["U", "F"] as [string, string]),
  back: Array.from({ length: n - 2 }, () => ["U", "B"] as [string, string]),
});

/**
 * Every arrangement of the last two edges' pieces in the two places: the four outer
 * pieces in any of the four outer places (a piece crossing to the other side of its edge,
 * or to the far place on the same side, lies the other way up), and on a 5×5 each middle
 * piece either way up. The whole pair of edges can also trade places, which the naming
 * already covers.
 */
export function allTwoEdges(n: number): TwoEdges[] {
  const m = n - 2;
  const solved = SOLVED_EDGES(n);
  // Outer places: front left, front right, back left, back right. A piece keeps its top
  // colour on top between front left and back right, and between front right and back
  // left; any other move turns it over.
  const outer = [
    { slot: "front", at: 0 },
    { slot: "front", at: m - 1 },
    { slot: "back", at: 0 },
    { slot: "back", at: m - 1 },
  ] as const;
  const family = [0, 1, 1, 0];
  const perms = (items: number[]): number[][] =>
    items.length <= 1
      ? [items]
      : items.flatMap((item, i) =>
          perms([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
            item,
            ...rest,
          ]),
        );
  const out: TwoEdges[] = [];
  for (const perm of perms([0, 1, 2, 3]))
    for (const flips of n === 5 ? [0, 1, 2, 3] : [0]) {
      const e: TwoEdges = {
        front: solved.front.map((p) => [...p] as [string, string]),
        back: solved.back.map((p) => [...p] as [string, string]),
      };
      perm.forEach((piece, place) => {
        const from = outer[piece] as (typeof outer)[number];
        const to = outer[place] as (typeof outer)[number];
        const [top, side] = solved[from.slot][from.at] as [string, string];
        e[to.slot][to.at] =
          family[piece] === family[place] ? [top, side] : [side, top];
      });
      if (flips & 1) e.front[1] = ["F", "U"];
      if (flips & 2) e.back[1] = ["B", "U"];
      out.push(e);
    }
  return out;
}

/** The picture of two edges in their own colours: top and front, top and back. */
function edgesPicture(key: string, n: number): string {
  const m = n - 2;
  const colour: Record<string, string> = { a: "U", b: "F", c: "U", d: "B" };
  const cells = Array.from({ length: n * n + 4 * n }, () => "x");
  const part = (i: number) => key.slice(i * m, (i + 1) * m);
  [...part(0)].forEach((l, i) => {
    cells[(n - 1) * n + 1 + i] = colour[l] as string;
  });
  [...part(1)].forEach((l, i) => {
    cells[n * n + 1 + i] = colour[l] as string;
  });
  [...part(2)].forEach((l, i) => {
    cells[1 + i] = colour[l] as string;
  });
  // The back's row is read from outside: right to left as the top shows it.
  [...part(3)].forEach((l, i) => {
    cells[n * n + 2 * n + (n - 2 - i)] = colour[l] as string;
  });
  return cells.join("");
}

/**
 * A last-two-edges case: every centre home, ten edges joined, and the pieces of two edges
 * mixed between the top's front and back places.
 */
export function seenEdges(s: CubeState, n: number): Seen | null {
  if (!centresHome(s, n)) return null;
  const all = edges(s, n);
  for (const [name, edge] of Object.entries(all))
    if (name !== "UF" && name !== "UB" && !joined(edge)) return null;
  const slot = ([top, side]: [string[], string[]]): Slot =>
    top.map((cell, i) => [cell, side[i] as string]);
  const two: TwoEdges = {
    front: slot(all.UF as [string[], string[]]),
    back: slot(all.UB as [string[], string[]]),
  };
  if (
    joined(all.UF as [string[], string[]]) &&
    joined(all.UB as [string[], string[]])
  )
    return null;
  const key = edgesKey(two);
  const own = named(two);
  if (!key || !own) return null;
  return { key, picture: edgesPicture(own, n) };
}

/** What a set's cases are read with. */
export function seen(set: BigSetId, s: CubeState): Seen | null {
  if (set === "four-parity") return seenParity(s);
  const n = set.startsWith("four-") ? 4 : 5;
  return set.endsWith("l2c") ? seenCentres(s, n) : seenEdges(s, n);
}

export const sizeOf = (set: BigSetId): 4 | 5 =>
  set.startsWith("four-") ? 4 : 5;

/**
 * Whether the set's goal holds on a cube.
 *
 * - Parity: OLL parity (`flip`) ends with every top edge pair joined and showing the top
 *   colour, over three solved layers; a PLL parity case ends solved, up to a U turn.
 * - Last two centres: every centre whole.
 * - Last two edges: every centre whole and all twelve edges joined.
 *
 * A face is whole when it is one colour, whichever: an algorithm may end with the cube
 * turned.
 */
export function goal(set: BigSetId, key: string, s: CubeState): boolean {
  const n = sizeOf(set);
  if (set === "four-parity") {
    if (key === "flip") return lowerSolved(s, n) && turnedOver(s)?.length === 0;
    return FACES.every((f) => uniform(s[f]));
  }
  if (!centresWhole(s, n)) return false;
  return set.endsWith("l2c") || Object.values(edges(s, n)).every(joined);
}

// Every supported reduction picture has home L and D centres. The
// rotation preceding the inverse only relabels colours. Two adjacent
// centres determine the sole possible relabelling.
const restore = new Map(
  ROTATIONS.map((rotation) => {
    const colours = cubeState(3, rotation);
    return [String(colours.L[4]) + colours.D[4], rotation] as const;
  }),
);
export function closed(set: BigSetId, alg: string): string | null {
  const n = sizeOf(set);
  const state = cubeState(n, invert(alg));
  const rotation = restore.get(String(state.L[n + 1]) + state.D[n + 1]);
  if (rotation === undefined) return null;
  const whole = rotation ? `${alg} ${rotation}` : alg;
  return seen(set, rotation ? cubeState(n, invert(whole)) : state)
    ? whole
    : null;
}

export type BigVerdict =
  | { ok: true; key: string; picture: string }
  | { ok: false; reason: string };

/** The case an algorithm solves: what its inverse makes on a solved cube. */
export function caseOfBig(set: BigSetId, alg: string): BigVerdict {
  const moves = wca(alg);
  if (!moves) return { ok: false, reason: "a turn is not in the notation" };
  const made = seen(set, cubeState(sizeOf(set), invert(moves)));
  if (!made)
    return { ok: false, reason: "its inverse makes no case of the set" };
  return { ok: true, ...made };
}

/**
 * The U turns before an algorithm from a case as drawn (`setup` makes the drawn case on a
 * solved cube), or -1 when no U turn before lets it reach the set's goal. PLL parity may
 * end a U turn away from solved.
 */
export function aufFrom(
  set: BigSetId,
  key: string,
  setup: string,
  alg: string,
): number {
  const n = sizeOf(set);
  const after = set === "four-parity" && key !== "flip" ? AUF : [""];
  for (let k = 0; k < 4; k++)
    for (const last of after)
      if (goal(set, key, cubeState(n, `${setup} ${AUF[k]} ${alg} ${last}`)))
        return k;
  return -1;
}
