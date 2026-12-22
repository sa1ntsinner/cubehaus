import { CORNER_PLACES, EDGE_PLACES } from "./cross";
import type { CubeState, Face } from "./cube";

/**
 * Where a piece of a 3×3 is, read from the sticker model: a piece is named by its home
 * faces (`DFR`, `FR`), which are also its colours' letters. Used to follow a first-two-
 * layers pair through the cross (the trainers) and to say whether a slot is solved.
 *
 * Places are named in the order of the tables in cross.ts, corners by the name cubers
 * use: `UFR UFL UBL UBR DFR DFL DBL DBR`, edges `UF UR UB UL DF DR DB DL FR FL BR BL`.
 */
export const CORNER_NAMES = [
  "UFR",
  "UFL",
  "UBL",
  "UBR",
  "DFR",
  "DFL",
  "DBL",
  "DBR",
] as const;
export const EDGE_NAMES = [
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

/** The four slots of the first two layers over a cross on D, each a corner and an edge. */
export const SLOTS = ["FR", "FL", "BL", "BR"] as const;
export type Slot = (typeof SLOTS)[number];
export const slotCorner = (slot: Slot) => `D${slot}`;
export const slotEdge = (slot: Slot) => slot as string;

export type PieceSpot = {
  kind: "corner" | "edge";
  /** The place it is at: an index into CORNER_NAMES or EDGE_NAMES, and that name. */
  place: number;
  name: string;
  /** The face each of the piece's colours shows on. */
  facing: Readonly<Record<string, Face>>;
  /** Every colour of the piece on the face with that colour's centre. */
  home: boolean;
};

type Sticker = readonly [Face, number];
const stickersIn = (rows: readonly (readonly (Face | number)[])[]) =>
  rows.map((row) => {
    const out: Sticker[] = [];
    for (let k = 0; k < row.length; k += 2)
      out.push([row[k] as Face, row[k + 1] as number]);
    return out;
  });
const PLACES = {
  corner: stickersIn(CORNER_PLACES),
  edge: stickersIn(EDGE_PLACES),
};
const stickersOf = (kind: "corner" | "edge", place: number) =>
  PLACES[kind][place] as Sticker[];

/** Where the piece with these colours is, and how it is turned. */
export function findPiece(state: CubeState, piece: string): PieceSpot {
  const kind = piece.length === 3 ? "corner" : "edge";
  for (const [place, stickers] of PLACES[kind].entries()) {
    // No piece has a colour twice, so the one with all of these is the one named.
    if (
      !stickers.every(([face, index]) =>
        piece.includes(state[face][index] as Face),
      )
    )
      continue;
    const colours = stickers.map(([face, index]) => state[face][index] as Face);
    const facing: Record<string, Face> = {};
    stickers.forEach(([face], k) => {
      facing[colours[k] as Face] = face;
    });
    return {
      kind,
      place,
      name: (kind === "corner" ? CORNER_NAMES : EDGE_NAMES)[place] as string,
      facing,
      home: stickers.every(([face], k) => colours[k] === state[face][4]),
    };
  }
  throw new RangeError(`No piece ${piece}`);
}

/** The faces of a place, in the order of its name: where a colour there can face. */
export function placeFaces(kind: "corner" | "edge", place: number): Face[] {
  return [
    ...((kind === "corner" ? CORNER_NAMES : EDGE_NAMES)[place] as string),
  ] as Face[];
}

const OFFSET: Record<Face, number> = { U: 0, L: 9, F: 18, R: 27, B: 36, D: 45 };

/**
 * For each of the 54 stickers, in the order of a state's faces (U L F R B D), whether it
 * belongs to one of the pieces named.
 */
export function pieceMask(
  state: CubeState,
  pieces: readonly string[],
): boolean[] {
  const mask = Array<boolean>(54).fill(false);
  for (const piece of pieces) {
    const spot = findPiece(state, piece);
    for (const [face, index] of stickersOf(spot.kind, spot.place))
      mask[OFFSET[face] + index] = true;
  }
  return mask;
}

/**
 * The cross of the D colour is solved: its four edges home. Read against the centres, so
 * it holds however the cube was turned whole on the way.
 */
export function crossSolved(state: CubeState): boolean {
  return ["DF", "DR", "DB", "DL"].every((edge) => findPiece(state, edge).home);
}

/** The slots whose corner and edge are both home. */
export function slotsSolved(state: CubeState): Slot[] {
  return SLOTS.filter(
    (slot) =>
      findPiece(state, slotCorner(slot)).home &&
      findPiece(state, slotEdge(slot)).home,
  );
}

/** Name each sticker by the face carrying its centre, keeping the current grip. */
export function byCentres(state: CubeState): CubeState {
  const faces = Object.keys(state) as Face[];
  const name = {} as Record<Face, Face>;
  for (const f of faces) name[state[f][4] as Face] = f;
  if (faces.every((f) => name[f] === f)) return state;
  return Object.fromEntries(
    faces.map((f) => [f, state[f].map((c) => name[c])]),
  ) as CubeState;
}
