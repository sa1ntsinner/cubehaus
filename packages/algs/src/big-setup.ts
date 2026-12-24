import { type CubeState, cubeFacelets, cubeState } from "@cubehaus/cube";
import { randomTurns } from "@cubehaus/cube/plan";
import { tidy } from "@cubehaus/cube/turns";
import type { CubeLayout } from "@cubehaus/scramble/state";
import { edges, ROTATIONS, seen, seenEdges, sizeOf } from "./big";
import type { BigSetId } from "./big-picture";
import CORES from "./data/big-cores.json";

/**
 * Random scrambles of the 4×4 and 5×5 that leave one case of a set, written in the turns
 * of an ordinary scramble. No solver of a whole big cube is needed: what makes a case on
 * them is a core of a dozen turns or so, found by our own search (scripts/big-cores.ts)
 * and never an algorithm of the base. Before the core the cube is turned at random; after
 * it, whole again but for the case, it is a 3×3, and the 3×3's solver leads it to a state
 * drawn from all those that show the case. The last two centres leave everything else
 * free, so there the turns after the core are random as well.
 */
export type Cores = {
  /** Every edge joined and every centre home, with a parity no 3×3 has: flip, swap. */
  parity: Record<string, string[]>;
  /** Last two edges, by the class up to where the two edges stand. */
  edges: Record<string, string[]>;
  /** Last two centres, by the class up to turns of the top and the front. */
  centres: Record<string, string[]>;
  /** Centres home, edges mixed: by an even number of swaps of their pieces, by an odd. */
  mixers: [string[], string[]];
};
const cores = CORES as unknown as Record<"4" | "5", Cores>;
const coresOf = (n: 4 | 5) => cores[`${n}`];

const pick = <T>(list: readonly T[], rng: () => number) =>
  list[Math.floor(rng() * list.length)] as T;
const after = (...parts: readonly (string | readonly string[])[]) =>
  parts
    .flat()
    .filter((part) => part !== "")
    .join(" ");
const AUF = ["", "U", "U2", "U'"] as const;

/** cubing's own order of the places, each named by its stickers, its first one first. */
const EDGE_PLACES = [
  "UF",
  "UR",
  "UB",
  "UL",
  "DF",
  "DR",
  "DB",
  "DL",
  "FR",
  "FL",
  "BR",
  "BL",
] as const;
const CORNER_PLACES = [
  "UFR",
  "URB",
  "UBL",
  "ULF",
  "DRF",
  "DFL",
  "DLB",
  "DBR",
] as const;

/** Where each corner's stickers are on an n×n×n, in the order of its name. */
function cornerStickers(n: number): [keyof CubeState, number][][] {
  const all = cubeFacelets(n);
  const near = { U: 1, D: 1, L: 0, R: 0, F: 2, B: 2 } as const;
  const far = (face: string) => (/[URF]/.test(face) ? n : 1);
  return CORNER_PLACES.map((name) =>
    [...name].map((face) => {
      const at = all.findIndex(
        (one) =>
          one.face === face &&
          [...name].every(
            (side) => one.cubie[near[side as keyof typeof near]] === far(side),
          ),
      );
      return [face as keyof CubeState, at % (n * n)];
    }),
  );
}
const stickers = new Map<number, ReturnType<typeof cornerStickers>>();

/**
 * A big cube with its edges joined, read as the 3×3 it has become. The two edges named in
 * `loose` are not: each is written as the piece of the place it stands on, as if it had
 * never moved.
 */
export function layoutOf(
  s: CubeState,
  n: number,
  loose: readonly string[] = [],
): CubeLayout {
  const all = edges(s, n);
  const home = (name: string) => EDGE_PLACES.indexOf(name as "UF");
  const out: CubeLayout = {
    edges: { pieces: [], orientation: [] },
    corners: { pieces: [], orientation: [] },
  };
  for (const [place, name] of EDGE_PLACES.entries()) {
    const [first, second] = all[name] as [string[], string[]];
    const shown = `${first[0]}${second[0]}`;
    const straight = home(shown);
    out.edges.pieces.push(
      loose.includes(name)
        ? place
        : straight >= 0
          ? straight
          : home(`${second[0]}${first[0]}`),
    );
    out.edges.orientation.push(!loose.includes(name) && straight < 0 ? 1 : 0);
  }
  let where = stickers.get(n);
  if (!where) {
    where = cornerStickers(n);
    stickers.set(n, where);
  }
  for (const corner of where) {
    const shown = corner.map(([face, at]) => s[face][at] as string);
    const turn = shown.findIndex((cell) => cell === "U" || cell === "D");
    const name = [0, 1, 2].map((i) => shown[(turn + i) % 3]).join("");
    out.corners.pieces.push(CORNER_PLACES.indexOf(name as "UFR"));
    out.corners.orientation.push((3 - turn) % 3);
  }
  return out;
}

const odd = (pieces: readonly number[]) => {
  let swaps = 0;
  for (let i = 0; i < pieces.length; i++)
    for (let j = i + 1; j < pieces.length; j++)
      if ((pieces[i] as number) > (pieces[j] as number)) swaps ^= 1;
  return swaps;
};
/** The parity no 3×3 has: an edge turned over, two pieces changed over. */
export const parityOf = ({ edges, corners }: CubeLayout): string =>
  `${edges.orientation.reduce((sum, flip) => sum + flip, 0) % 2}${
    odd(edges.pieces) ^ odd(corners.pieces)
  }`;

/** The edges whose pieces are not together. */
export const looseEdges = (s: CubeState, n: number): string[] =>
  Object.entries(edges(s, n))
    .filter(([, sides]) =>
      sides.some((cells) => cells.some((cell) => cell !== cells[0])),
    )
    .map(([name]) => name);

const sidesOf = (all: ReturnType<typeof edges>, spot: string) => {
  const own = all[spot];
  const [b, a] = all[`${spot[1]}${spot[0]}`] ?? [[], []];
  return own ?? [a, b];
};
const OUTER = ["U", "D", "L", "R", "F", "B"].flatMap((side) =>
  ["", "2", "'"].map((amount) => side + amount),
);
/** Where a turn takes an edge's sticker, by the place's two letters, its own face first. */
const carried = (() => {
  const spots = EDGE_PLACES.flatMap((name) => [name, `${name[1]}${name[0]}`]);
  const table = new Map<string, Map<string, string>>();
  // On a solved 3×3 an edge is told by its two colours, so a turn names every sticker.
  for (const turn of OUTER) {
    const all = edges(cubeState(3, turn), 3);
    const to = new Map<string, string>();
    for (const spot of spots) {
      const [a, b] = sidesOf(all, spot);
      to.set(`${a[0]}${b[0]}`, spot);
    }
    table.set(turn, to);
  }
  return table;
})();

export type Placed = {
  /** Outer turns that bring the two edges to the top's front and back. */
  turns: string[];
  /** Which edge comes to the front and which to the back, and whether turned over. */
  front: { from: string; over: boolean };
  back: { from: string; over: boolean };
};
/** The eight ways two edges can come to the top's front and back. */
const placed = new Map<string, Placed[]>();
export function placings(a: string, b: string): Placed[] {
  const start = `${a} ${b}`;
  const known = placed.get(start);
  if (known) return known;
  const found = new Map<string, string[]>([[start, []]]);
  const queue = [start];
  const out: Placed[] = [];
  for (const at of queue) {
    const turns = found.get(at) as string[];
    const [first, second] = at.split(" ") as [string, string];
    const is = (spot: string, place: string) =>
      spot === place || spot === `${place[1]}${place[0]}`;
    const spots = { UF: first, UB: second };
    if (is(first, "UF") && is(second, "UB"))
      out.push({
        turns,
        front: { from: a, over: spots.UF !== "UF" },
        back: { from: b, over: spots.UB !== "UB" },
      });
    else if (is(first, "UB") && is(second, "UF"))
      out.push({
        turns,
        front: { from: b, over: second !== "UF" },
        back: { from: a, over: first !== "UB" },
      });
    for (const turn of OUTER) {
      const to = carried.get(turn) as Map<string, string>;
      const next = `${to.get(first)} ${to.get(second)}`;
      if (found.has(next)) continue;
      found.set(next, [...turns, turn]);
      queue.push(next);
    }
  }
  placed.set(start, out);
  return out;
}

/**
 * The class of the last two edges, wherever they stand; null when more are apart. On a 5×5
 * one of the two may be whole, and then any whole edge is the other.
 */
export function edgesClass(s: CubeState, n: number): string | null {
  const [a, b = EDGE_PLACES.find((name) => name !== a), more] = looseEdges(
    s,
    n,
  );
  if (!a || !b || more) return null;
  const keys = placings(a, b).map(
    ({ turns }) => seenEdges(cubeState(n, turns.join(" "), s), n)?.key,
  );
  return keys.includes(undefined) ? null : (keys.sort()[0] as string);
}

const turned = (cells: readonly string[], m: number) =>
  Array.from({ length: m * m }, (_, i) => {
    const r = Math.floor(i / m);
    return cells[(m - 1 - (i % m)) * m + r] as string;
  });
export function centreOf(face: readonly string[], n: number): string[] {
  return face.filter((_, i) => {
    const r = Math.floor(i / n);
    const c = i % n;
    return r > 0 && r < n - 1 && c > 0 && c < n - 1;
  });
}
/** The top and front centres at each of their sixteen angles: turns of U, turns of F. */
export function centreAngles(s: CubeState, n: number): string[][] {
  const angles = (face: readonly string[]) => {
    const list = [centreOf(face, n)];
    while (list.length < 4) list.push(turned(list.at(-1) as string[], n - 2));
    return list.map((cells) => cells.join(""));
  };
  const front = angles(s.F);
  return angles(s.U).map((top) => front.map((below) => `${top}-${below}`));
}
export const centresClass = (s: CubeState, n: number): string =>
  centreAngles(s, n).flat().sort()[0] as string;

/** What a big cube's scramble needs of the 3×3's solver (packages/scramble). */
export type Three = {
  /** Turns of a 3×3 from one state to another, to be written after `before`. */
  lead(
    from: CubeLayout,
    to: CubeLayout,
    before: readonly string[],
  ): Promise<string>;
  /** A random legal state with these edges given, by place: the piece and its flip. */
  random(
    edges: ReadonlyMap<number, { piece: number; orientation: number }>,
  ): CubeLayout;
  /** The same case with everything it does not fix drawn at random. */
  mixTop(layout: CubeLayout): CubeLayout;
};

/** A case as today's set-up makes it, held with its own centres home. */
function told(set: BigSetId, moves: string) {
  const n = sizeOf(set);
  for (const rotation of ROTATIONS) {
    const lead = after(rotation, moves);
    const state = cubeState(n, lead);
    const case_ = seen(set, state);
    if (case_) return { state, lead: rotation, case_ };
  }
  throw new RangeError(`${moves} makes no case of ${set}`);
}

const ATTEMPTS = 200;
export async function bigSetup(
  set: BigSetId,
  moves: string,
  rng: () => number,
  three: Three,
): Promise<string> {
  const n = sizeOf(set);
  const { state, lead, case_ } = told(set, moves);
  const key = set.endsWith("l2c")
    ? centresClass(state, n)
    : set.endsWith("l2e")
      ? (edgesClass(state, n) as string)
      : "";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const made = await (set === "four-parity"
      ? parity(cubeState(n, after(pick(AUF, rng), lead, moves)), case_.key)
      : set.endsWith("l2c")
        ? centres()
        : twoEdges());
    if (made && tidy(made)) return made.join(" ");
  }
  throw new Error(`No scramble for ${moves} of ${set}`);

  /** Three solved layers, the top as the case has it. */
  async function parity(
    at: CubeState,
    case_: string,
  ): Promise<string[] | null> {
    const own = layoutOf(at, n);
    // OLL parity says nothing of where the top's pieces are, only how they lie.
    const goal = case_ === "flip" ? three.mixTop(own) : own;
    const core = pick(coresOf(4).parity[parityOf(goal)] ?? [], rng);
    if (!core) throw new RangeError(`No core of parity ${parityOf(goal)}`);
    const opening = [...randomTurns(4, rng), ...core.split(" ")];
    if (!tidy(opening)) return null;
    const from = layoutOf(cubeState(n, opening.join(" ")), n);
    return [...opening, ...(await three.lead(from, goal, opening)).split(" ")];
  }

  async function twoEdges(): Promise<string[] | null> {
    const core = pick(coresOf(n).edges[key] ?? [], rng);
    if (!core) throw new RangeError(`No core for ${case_.key} of ${set}`);
    const opening = [...randomTurns(4, rng), ...core.split(" ")];
    if (!tidy(opening)) return null;
    const met = cubeState(n, opening.join(" "));
    const apart = looseEdges(met, n);
    const [
      first,
      second = pick(
        EDGE_PLACES.filter((name) => !apart.includes(name)),
        rng,
      ),
    ] = apart as [string, string?];
    const fit = placings(first, second).filter(
      ({ turns }) =>
        seenEdges(cubeState(n, turns.join(" "), met), n)?.picture ===
        case_.picture,
    );
    if (fit.length === 0) return null;
    const { front, back } = pick(fit, rng);
    const at = ({ from, over }: Placed["front"]) => ({
      piece: EDGE_PLACES.indexOf(from as "UF"),
      orientation: over ? 1 : 0,
    });
    // Everything but the two edges is drawn: which of the joined ones is where, and the
    // corners. The turns after the core are any 3×3 state that brings the two home.
    const goal = three.random(
      new Map([
        [0, at(front)],
        [2, at(back)],
      ]),
    );
    const solved = layoutOf(cubeState(n, ""), n);
    return [
      ...opening,
      ...(await three.lead(solved, goal, opening)).split(" "),
    ];
  }

  async function centres(): Promise<string[] | null> {
    const pool = coresOf(n);
    const core = pick(pool.centres[key] ?? [], rng);
    if (!core) throw new RangeError(`No core for ${case_.key} of ${set}`);
    // Whether the edges' pieces are an odd number of swaps from home is even odds.
    const parts = [
      pick(pool.mixers[rng() < 0.5 ? 0 : 1], rng),
      ...Array.from({ length: n - 4 }, () => pick(pool.mixers[0], rng)),
      core,
    ].flatMap((part) => [...randomTurns(3, rng), ...part.split(" ")]);
    if (!tidy(parts)) return null;
    const want = centreAngles(state, n)[0]?.[0] as string;
    const angles = centreAngles(cubeState(n, parts.join(" ")), n);
    const fit = angles.flatMap((row, u) =>
      row.flatMap((shown, f) => (shown === want ? [[u, f] as const] : [])),
    );
    const [u, f] = pick(fit, rng);
    return closeWith(parts, u, f, rng);
  }
}

/** Random turns at the end that turn the top and the front by so many quarters in all. */
function closeWith(
  parts: readonly string[],
  u: number,
  f: number,
  rng: () => number,
): string[] | null {
  const end = randomTurns(8, rng);
  for (const [side, want] of [
    ["U", u],
    ["F", f],
  ] as const) {
    const at = end.findLastIndex((turn) => turn[0] === side);
    if (at < 0) return null;
    const others = end.reduce(
      (sum, turn, i) =>
        turn[0] === side && i !== at
          ? sum + (turn.endsWith("2") ? 2 : turn.endsWith("'") ? 3 : 1)
          : sum,
      0,
    );
    const left = (((want - others) % 4) + 4) % 4;
    if (left === 0) return null;
    end[at] = side + ["", "", "2", "'"][left];
  }
  return [...parts, ...end];
}
