import { randomTurns } from "@cubehaus/cube/plan";
import { takenBack, tidy } from "@cubehaus/cube/turns";
import { KPattern, KTransformation } from "cubing/kpuzzle";
import { kpuzzle333, solve333 } from "./cubing";
import type { CubeLayout, Orbit } from "./training-state";

/**
 * Scrambles of the 3×3 that leave a case and are nothing but random otherwise: a state is
 * drawn from all those that show the case, the solver the timer's scrambles use solves
 * it, and the solution taken back is the scramble.
 */

/** What a case leaves open, as pieces in cubing's order. */
export type Open = {
  /** Pieces that may stand on one another's places, any way round. */
  edges: readonly number[];
  corners: readonly number[];
  /** Pieces that may change places, each place keeping how the piece on it lies. */
  turnedEdges: readonly number[];
  turnedCorners: readonly number[];
};
const TOP = [0, 1, 2, 3];
const NONE: Open = {
  edges: [],
  corners: [],
  turnedEdges: [],
  turnedCorners: [],
};
/** The slots of the first two layers: their edge and their corner. */
export const SLOT_PIECES = {
  FR: [8, 4],
  FL: [9, 5],
  BR: [10, 7],
  BL: [11, 6],
} as const;
export type OpenSlot = keyof typeof SLOT_PIECES;

export const OPEN = {
  /** Every piece as it is; only the turn of the top after it is drawn. */
  nothing: NONE,
  /** A pair over solved slots: the last layer is anything. */
  top: { ...NONE, edges: TOP, corners: TOP },
  /** The top's colour as the case has it, its pieces in any order. */
  order: { ...NONE, turnedEdges: TOP, turnedCorners: TOP },
  /** The top's corners as the case has them, its edges in any order. */
  edgeOrder: { ...NONE, turnedEdges: TOP },
  /** The top's edges by how they lie, its corners anything. */
  edgesUp: { ...NONE, turnedEdges: TOP, corners: TOP },
  /** Two blocks at the sides and the corners: the other six edges are anything. */
  middle: { ...NONE, edges: [...TOP, 4, 6] },
  /** Two blocks but for one pair: the corners and the other six edges. */
  aroundBlocks: { ...NONE, edges: [...TOP, 4, 6], corners: TOP },
  /** A cross alone. */
  allButCross: {
    ...NONE,
    edges: [...TOP, 8, 9, 10, 11],
    corners: [...TOP, 4, 5, 6, 7],
  },
} as const satisfies Record<string, Open>;

/** The last layer and some slots, in any order. */
export const openSlots = (slots: readonly OpenSlot[]): Open => ({
  ...NONE,
  edges: [...TOP, ...slots.map((slot) => SLOT_PIECES[slot][0])],
  corners: [...TOP, ...slots.map((slot) => SLOT_PIECES[slot][1])],
});

const shuffled = (list: readonly number[], rng: () => number) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j] as number, out[i] as number];
  }
  return out;
};
const odd = (pieces: readonly number[]) => {
  let swaps = 0;
  for (let i = 0; i < pieces.length; i++)
    for (let j = i + 1; j < pieces.length; j++)
      if ((pieces[i] as number) > (pieces[j] as number)) swaps ^= 1;
  return swaps;
};
const sum = (list: readonly number[]) =>
  list.reduce((all, one) => all + one, 0);

function drawOrbit(
  { pieces, orientation }: Orbit,
  ways: number,
  free: readonly number[],
  turned: readonly number[],
  rng: () => number,
): Orbit {
  const out = { pieces: [...pieces], orientation: [...orientation] };
  for (const some of [free, turned]) {
    const places = [...pieces.keys()].filter((at) =>
      some.includes(pieces[at] as number),
    );
    const mixed = shuffled(
      places.map((at) => pieces[at] as number),
      rng,
    );
    for (const [k, at] of places.entries()) out.pieces[at] = mixed[k] as number;
    if (some !== free || places.length === 0) continue;
    const whole = sum(orientation) % ways;
    for (const at of places) out.orientation[at] = Math.floor(rng() * ways);
    // They add up as before: the last one follows from the others.
    const last = places.at(-1) as number;
    out.orientation[last] = 0;
    out.orientation[last] =
      (((whole - sum(out.orientation)) % ways) + ways) % ways;
  }
  return out;
}

/**
 * One of the states that agree with `layout` in all but what is open, each as likely as
 * any other. A single swap cannot be made on a cube, so where the draw comes out one swap
 * away from `layout` two open pieces change places; with `parity` false (a big cube may be
 * a swap away from any 3×3) it is left as it is drawn.
 */
export function drawLike(
  layout: CubeLayout,
  open: Open,
  rng: () => number,
  parity = true,
): CubeLayout {
  const edges = drawOrbit(layout.edges, 2, open.edges, open.turnedEdges, rng);
  const corners = drawOrbit(
    layout.corners,
    3,
    open.corners,
    open.turnedCorners,
    rng,
  );
  const was = odd(layout.edges.pieces) ^ odd(layout.corners.pieces);
  if (parity && (odd(edges.pieces) ^ odd(corners.pieces)) !== was) {
    const [orbit, some] = (
      [
        [edges, open.edges],
        [edges, open.turnedEdges],
        [corners, open.corners],
        [corners, open.turnedCorners],
      ] as const
    ).find(([, pieces]) => pieces.length > 1) as [Orbit, readonly number[]];
    const [a, b] = some.map((piece) => orbit.pieces.indexOf(piece)) as [
      number,
      number,
    ];
    [orbit.pieces[a], orbit.pieces[b]] = [
      orbit.pieces[b] as number,
      orbit.pieces[a] as number,
    ];
  }
  return { edges, corners };
}

type Data = { pieces: number[]; orientation: number[] };
export const layoutOfPattern = (pattern: KPattern): CubeLayout => {
  const { EDGES, CORNERS } = pattern.patternData as unknown as Record<
    string,
    Data
  >;
  const copy = (orbit: Data | undefined): Orbit => ({
    pieces: [...(orbit?.pieces ?? [])],
    orientation: [...(orbit?.orientation ?? [])],
  });
  return { edges: copy(EDGES), corners: copy(CORNERS) };
};

type Puzzle = Awaited<ReturnType<typeof kpuzzle333>>;
export function patternOf(layout: CubeLayout, puzzle: Puzzle): KPattern {
  const solved = puzzle.defaultPattern().patternData;
  return new KPattern(puzzle, {
    ...solved,
    EDGES: layout.edges,
    CORNERS: layout.corners,
  });
}
/** What takes a solved cube to a state, to be put after other turns. */
const wayTo = ({ edges, corners }: CubeLayout, puzzle: Puzzle) =>
  new KTransformation(puzzle, {
    ...puzzle.identityTransformation().transformationData,
    EDGES: { permutation: edges.pieces, orientationDelta: edges.orientation },
    CORNERS: {
      permutation: corners.pieces,
      orientationDelta: corners.orientation,
    },
  });

/** How long an ordinary scramble of the 3×3 is: the solver's own are 18 to 21 turns. */
export const SCRAMBLE_LENGTH = { least: 17, most: 22 } as const;
const TURN = /^[ULFRBD][2']?$/;
/**
 * A scramble of ordinary length that reaches the state exactly, played back before it is
 * returned. The solver answers one state always with the same turns, and one near solved
 * with the few turns back, which is the answer itself. So the scramble starts with random
 * turns, some more near solved, and the solver leads on from them. `before` are turns it
 * is written after.
 */
export async function scrambleTo(
  layout: CubeLayout,
  rng: () => number,
  before: readonly string[] = [],
): Promise<string> {
  const puzzle = await kpuzzle333();
  const target = patternOf(layout, puzzle);
  const way = wayTo(layout, puzzle);
  let near = false;
  for (;;) {
    const some = (near ? 3 : 1) + Math.floor(rng() * 2);
    const opening = randomTurns(some, rng);
    const rest = puzzle
      .defaultPattern()
      .applyAlg(takenBack(opening).join(" "))
      .applyTransformation(way);
    const turns = [
      ...opening,
      ...(await solve333(rest))
        .invert()
        .toString()
        .split(/\s+/)
        .filter(Boolean)
        .map((turn) => turn.replace("2'", "2")),
    ];
    near ||= turns.length < SCRAMBLE_LENGTH.least;
    if (
      turns.length < SCRAMBLE_LENGTH.least ||
      turns.length > SCRAMBLE_LENGTH.most ||
      !tidy([...before.slice(-2), ...turns])
    )
      continue;
    const wrong = turns.find((turn) => !TURN.test(turn));
    if (wrong) throw new Error(`Unexpected turn ${wrong}`);
    const scramble = turns.join(" ");
    if (!puzzle.defaultPattern().applyAlg(scramble).isIdentical(target))
      throw new Error("The scramble does not reach the drawn state");
    return scramble;
  }
}

const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);
const AUF = ["", "U", "U2", "U'"] as const;

/**
 * The state some moves make of a solved cube, the top turned by a random quarter before
 * them: the same case, some quarters from solved at its end. The centres stand at home;
 * moves that leave the cube held another way are made on a cube held for them, and then
 * it is still the last layer that is turned, on whichever side it stands as they begin.
 */
export async function stateLike(
  moves: string,
  open: Open,
  rng: () => number,
): Promise<CubeLayout> {
  const puzzle = await kpuzzle333();
  const top = AUF[Math.floor(rng() * 4)] as string;
  for (const hold of HOLDS) {
    const pattern = puzzle
      .defaultPattern()
      .applyAlg([top, hold, moves].filter(Boolean).join(" "));
    const centres = pattern.patternData.CENTERS?.pieces ?? [];
    if (centres.every((piece, place) => piece === place))
      return drawLike(layoutOfPattern(pattern), open, rng);
  }
  throw new RangeError(`${moves} leaves the centres between the sides`);
}

/** Whether the case is made: all it does not leave open is home, the top's turn apart. */
function caseMade(state: CubeLayout, open: Open): boolean {
  const { edges, corners } = state;
  const quarter = (orbit: Orbit, some: readonly number[]) => {
    const place = orbit.pieces.findIndex(
      (piece) => piece < 4 && !some.includes(piece),
    );
    return place < 0 || place > 3
      ? 0
      : ((orbit.pieces[place] as number) - place + 4) % 4;
  };
  const home = (
    orbit: Orbit,
    free: readonly number[],
    turned: readonly number[],
    turn: number,
  ) =>
    orbit.pieces.every((piece, place) => {
      if (free.includes(piece)) return true;
      if (orbit.orientation[place] !== 0) return false;
      if (turned.includes(piece)) return turned.includes(place);
      return piece < 4 && place < 4
        ? (place + turn) % 4 === piece
        : piece === place;
    });
  const loose = [
    [...open.edges, ...open.turnedEdges],
    [...open.corners, ...open.turnedCorners],
  ] as const;
  const turn = quarter(corners, loose[1]) || quarter(edges, loose[0]);
  return (
    home(edges, open.edges, open.turnedEdges, turn) &&
    home(corners, open.corners, open.turnedCorners, turn)
  );
}
/** So many of its last turns, taken back, never make the case. */
const UNREAD = 12;

/**
 * A scramble to a random state that shows the case `moves` make. Its end is never a way
 * to solve it read from right to left, one the base has or any other.
 */
export async function scrambleLike(
  moves: string,
  open: Open,
  rng: () => number,
): Promise<string> {
  const puzzle = await kpuzzle333();
  for (;;) {
    const scramble = await scrambleTo(await stateLike(moves, open, rng), rng);
    const turns = scramble.split(" ");
    let state = puzzle.defaultPattern().applyAlg(scramble);
    let read = false;
    for (const back of takenBack(turns).slice(0, UNREAD)) {
      state = state.applyMove(back);
      if (caseMade(layoutOfPattern(state), open)) read = true;
    }
    if (!read) return scramble;
  }
}
