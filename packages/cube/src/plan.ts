import { crossDistance, crossStateOf, solveCross, solveCrosses } from "./cross";
import { cubeState, cubeTurn } from "./cube";
import { holdingFaces, renameTurns } from "./holding";
import {
  crossSolved,
  findPiece,
  type PieceSpot,
  SLOTS,
  type Slot,
  slotCorner,
  slotEdge,
  slotsSolved,
} from "./pieces";
import { solveXCross } from "./xcross";

/**
 * Planning the start of a solve: the cross, the cross with one pair (an xcross), and
 * where a pair goes while the cross is made. Everything is worked out on a scramble
 * written as the cube is held, the cross colour at the bottom: `held` is that scramble,
 * the turns named by the faces in the person's hands, so the answers are the turns they
 * make. `scrambleFor` writes the same scramble for the scrambling orientation.
 */
export type Plan = {
  held: string;
  /** A shortest cross. */
  cross: string[];
  /** A shortest cross with each slot's pair solved. */
  slots: Record<Slot, string[]>;
};

/** A shortest cross and a shortest xcross for each slot. */
export function planOf(held: string): Plan {
  const slots = {} as Record<Slot, string[]>;
  SLOTS.forEach((slot, index) => {
    const found = solveXCross(held, "D", { slot: index });
    if (!found) throw new Error(`No xcross for ${slot}`);
    slots[slot] = found.moves;
  });
  return { held, cross: solveCross(held, "D").moves, slots };
}

/** The slots, shortest xcross first (ties in the slots' own order). */
export const slotsByLength = (plan: Plan): Slot[] =>
  [...SLOTS].sort((a, b) => plan.slots[a].length - plan.slots[b].length);
export const bestLength = (plan: Plan) =>
  Math.min(...SLOTS.map((slot) => plan.slots[slot].length));

/**
 * The xcross trainer's steps, easiest first:
 * - `free`: the best xcross is no longer than the cross: the pair comes with the cross;
 * - `plus1`: it costs one turn more than the cross;
 * - `five`, `six`, `seven`: the best xcross takes at most five, exactly six, exactly
 *   seven turns;
 * - `any`: whatever the scramble gives;
 * - `worth`: any scramble, asked first whether an xcross pays (`worthIt`).
 * Of random scrambles about 8% are `free`, 43% `plus1`, 2% `five`, 10% `six` and 46%
 * `seven` (measured on 300; the rest take eight or nine).
 */
export const X_LEVELS = [
  "free",
  "plus1",
  "five",
  "six",
  "seven",
  "any",
  "worth",
] as const;
export type XLevel = (typeof X_LEVELS)[number];

export function fitsLevel(plan: Plan, level: XLevel): boolean {
  const best = bestLength(plan);
  switch (level) {
    case "free":
      return best <= plan.cross.length && best > 0;
    case "plus1":
      return best === plan.cross.length + 1;
    case "five":
      return best <= 5 && best >= 3;
    case "six":
      return best === 6;
    case "seven":
      return best === 7;
    case "any":
    case "worth":
      return true;
  }
}

/**
 * Whether an xcross pays on this scramble: its shortest is at most two moves over the
 * shortest cross. Two moves for a whole pair is far less than the pair takes after it.
 */
export const worthIt = (plan: Plan) =>
  bestLength(plan) <= plan.cross.length + 2;

const FACES = "ULFRBD";
const OPPOSITE = [5, 3, 4, 1, 2, 0];
/** Random face turns: never one face twice running, two opposite faces in one order. */
export function randomTurns(length: number, rng: () => number): string[] {
  const turns: string[] = [];
  let last = -1;
  while (turns.length < length) {
    const face = Math.floor(rng() * 6);
    if (face === last) continue;
    if (OPPOSITE[face] === last && face < last) continue;
    turns.push(`${FACES[face]}${["", "2", "'"][Math.floor(rng() * 3)]}`);
    last = face;
  }
  return turns;
}

/** Turns in a drawn scramble: enough for the first pieces to be as mixed as any. */
export const SCRAMBLE_TURNS = 22;

/**
 * A scramble of random turns that fits the level, with its answers. The rarest level
 * (`five`) takes about fifty draws, each well under a millisecond.
 */
export function drawPlan(level: XLevel, rng: () => number): Plan {
  for (let attempt = 0; attempt < 20_000; attempt++) {
    const plan = planOf(randomTurns(SCRAMBLE_TURNS, rng).join(" "));
    if (plan.cross.length >= 2 && fitsLevel(plan, level)) return plan;
  }
  throw new Error(`No scramble for ${level}`);
}

/**
 * The cross trainer's levels by the length of the shortest cross: five moves or fewer,
 * six, seven, eight, or whatever the scramble gives. Of random scrambles about a third
 * take five or fewer, two fifths six, a fifth seven and under one in a hundred eight.
 */
export const CROSS_LEVELS = ["five", "six", "seven", "eight", "any"] as const;
export type CrossLevel = (typeof CROSS_LEVELS)[number];

export function fitsCross(length: number, level: CrossLevel): boolean {
  switch (level) {
    case "five":
      return length <= 5;
    case "six":
      return length === 6;
    case "seven":
      return length === 7;
    case "eight":
      return length === 8;
    case "any":
      return true;
  }
}

/** A plan with a few of its shortest crosses, each a different route. */
export type CrossPlan = Plan & { crosses: string[][] };

/**
 * A scramble of random turns whose shortest cross on D fits the level, with its
 * answers. The length is read from the cross table, so a draw costs a few microseconds
 * and even the rare eight takes well under a second.
 */
export function drawCross(level: CrossLevel, rng: () => number): CrossPlan {
  for (let attempt = 0; attempt < 200_000; attempt++) {
    const held = randomTurns(SCRAMBLE_TURNS, rng).join(" ");
    const length = crossDistance(crossStateOf(held, "D"));
    if (length < 2 || !fitsCross(length, level)) continue;
    return { ...planOf(held), crosses: solveCrosses(held, "D", 4) };
  }
  throw new Error(`No scramble for ${level}`);
}

/** The held scramble as it is turned in the scrambling orientation. */
export function scrambleFor(held: string, holding: string): string {
  return renameTurns(held, holdingFaces(holding));
}

/** What a typed solution does to the scramble. */
export type Checked = {
  /** Its turns, or null when a word in it is not a turn. */
  moves: string[] | null;
  /** Turns counted: a turn of the whole cube is not one. */
  count: number;
  cross: boolean;
  /** The slots solved with it. */
  slots: Slot[];
  /**
   * The cross edges in place after it, at the best turn of the bottom layer, and that
   * turn (0 to 3 quarter turns of D) when the cross itself is not solved.
   */
  edges: number;
  turn: number;
};

/** The cross edges home, at each quarter turn of D after `turns`, the best kept. */
function crossEdges(turns: string): { edges: number; turn: number } {
  let best = { edges: -1, turn: 0 };
  for (const [turn, after] of ["", "D", "D2", "D'"].entries()) {
    const state = cubeState(3, `${turns} ${after}`);
    const edges = ["DF", "DR", "DB", "DL"].filter(
      (edge) => findPiece(state, edge).home,
    ).length;
    if (edges > best.edges) best = { edges, turn };
  }
  return best;
}

export function parseTurns(text: string): string[] | null {
  const moves = text
    .replace(/[()[\],]/g, " ")
    .replace(/[’′`]/g, "'")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return moves.every((move) => cubeTurn(move, 3)) ? moves : null;
}

export function checkSolution(held: string, text: string): Checked {
  const moves = parseTurns(text);
  if (!moves)
    return {
      moves: null,
      count: 0,
      cross: false,
      slots: [],
      edges: 0,
      turn: 0,
    };
  const turns = `${held} ${moves.join(" ")}`;
  const state = cubeState(3, turns);
  const cross = crossSolved(state);
  return {
    moves,
    count: moves.filter((move) => !/^[xyz]/.test(move)).length,
    cross,
    slots: cross ? slotsSolved(state) : [],
    ...(cross ? { edges: 4, turn: 0 } : crossEdges(turns)),
  };
}

/** For each slot, a shortest way to solve its pair once `cross` has been made. */
export function pairsAfter(
  held: string,
  cross: readonly string[],
): Record<Slot, string[]> {
  const after = `${held} ${cross.join(" ")}`;
  const out = {} as Record<Slot, string[]>;
  SLOTS.forEach((slot, index) => {
    const found = solveXCross(after, "D", { slot: index });
    if (!found) throw new Error(`No pair for ${slot}`);
    out[slot] = found.moves;
  });
  return out;
}

/** Where a slot's corner and edge are before the cross and once it is made. */
export type Tracked = {
  corner: { before: PieceSpot; after: PieceSpot };
  edge: { before: PieceSpot; after: PieceSpot };
};

export function trackPair(
  held: string,
  cross: readonly string[],
  slot: Slot,
): Tracked {
  const before = cubeState(3, held);
  const after = cubeState(3, `${held} ${cross.join(" ")}`);
  return {
    corner: {
      before: findPiece(before, slotCorner(slot)),
      after: findPiece(after, slotCorner(slot)),
    },
    edge: {
      before: findPiece(before, slotEdge(slot)),
      after: findPiece(after, slotEdge(slot)),
    },
  };
}
