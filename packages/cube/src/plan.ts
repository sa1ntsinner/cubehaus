import { solveCross } from "./cross";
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
 * - `any`: whatever the scramble gives.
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
      return true;
  }
}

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
};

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
  if (!moves) return { moves: null, count: 0, cross: false, slots: [] };
  const state = cubeState(3, `${held} ${moves.join(" ")}`);
  const cross = crossSolved(state);
  return {
    moves,
    count: moves.filter((move) => !/^[xyz]/.test(move)).length,
    cross,
    slots: cross ? slotsSolved(state) : [],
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
