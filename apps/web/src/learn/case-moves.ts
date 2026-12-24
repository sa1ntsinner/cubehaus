import {
  type F2lSetId,
  type F2lSlot,
  type Start,
  slotOf,
  startOf,
  type TrainerCaseData,
  U_TURN,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { caseSetup } from "../alg-setup";
import { pairAngle } from "../f2l-cards";
import { fromYawPitch, type Quat } from "../scramble/cube-math";
import type { Unsaid } from "../scramble/unsaid";
import type { TrainSet } from "../train-state";

type Alg = TrainerCaseData["algs"][number];

/**
 * The picture and the moves of a case, which always agree (DESIGN.md section 14c, *The
 * picture and the moves*). The app folds an algorithm's first turn of the top into the
 * picture (start.ts). F2L is the one exception, wherever a case is learnt: its picture
 * stands the one way its list draws it, the corner over its slot, so the turn that brings
 * the pieces from there to where the algorithm begins is written.
 */
export const keepsTurn = (set: string): boolean =>
  slotOf(set as F2lSetId) !== null;

/** Where the picture of a case stands, for the lines of its algorithms to start from. */
export function pictureStart(
  set: string,
  c: TrainerCaseData,
  mine: Alg | undefined,
): Start | undefined {
  if (keepsTurn(set))
    return { turns: pairAngle(c), rotation: 0, moves: "", dropped: 0 };
  return mine ? startOf(mine, yFoldOf(set)) : undefined;
}

/** The turn of the top written before an algorithm, 0 to 3 quarters. */
export function leadOf(
  set: string,
  alg: Pick<Alg, "moves" | "auf">,
  from: Start | undefined,
): number {
  const own = startOf(alg, yFoldOf(set));
  return from ? (own.turns - from.turns + 4) % 4 : 0;
}

/** The moves of an algorithm as the hands make them from the picture. */
export function movesFrom(
  set: string,
  alg: Pick<Alg, "moves" | "auf">,
  from: Start | undefined,
): string {
  const own = startOf(alg, yFoldOf(set));
  const turned = from ? (own.rotation - from.rotation + 4) % 4 : 0;
  return [
    U_TURN[leadOf(set, alg, from)],
    ["", "y", "y2", "y'"][turned],
    own.moves,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Turns of one side in a row as the one turn they are: `U U` is `U2`, `U' U` is none. */
export function addUp(moves: readonly string[]): string[] {
  const sum: { side: string; quarters: number }[] = [];
  for (const move of moves) {
    const [, side = move, twice, back] = /^(.+?)(2?)('?)$/.exec(move) ?? [];
    const quarters = (twice ? 2 : 1) * (back ? 3 : 1);
    const last = sum.at(-1);
    if (last?.side !== side) sum.push({ side, quarters: quarters % 4 });
    else {
      last.quarters = (last.quarters + quarters) % 4;
      if (last.quarters === 0) sum.pop();
    }
  }
  return sum.map(({ side, quarters }) => side + ["", "", "2", "'"][quarters]);
}

/** A turn of one side after some moves: folded into the same side's turns they end with. */
export function thenTurn(moves: string, quarters: number, side = "U"): string {
  const words = moves.split(" ").filter(Boolean);
  let sum = quarters;
  while (words.length > 0) {
    const last = ["", "'", "2", "2'"].indexOf(
      words.at(-1)?.startsWith(side) ? (words.at(-1) as string).slice(1) : "-",
    );
    if (last < 0) break;
    sum += [1, 3, 2, 2][last] as number;
    words.pop();
  }
  const turn = ["", side, `${side}2`, `${side}'`][((sum % 4) + 4) % 4];
  return [...words, ...(turn ? [turn] : [])].join(" ");
}

/** The moves that set the case up on a cube whose part before it is made. */
export function setupMoves(
  set: string,
  c: TrainerCaseData,
  alg: Alg,
  from: Start | undefined,
  own: (alg: Alg) => boolean = () => false,
): string {
  const setup = caseSetup(set, c, alg, own);
  const lead = keepsTurn(set) ? leadOf(set, alg, from) : 0;
  return lead === 0 ? setup : thenTurn(setup, -lead);
}

/** Above the slot's corner, as the flat pictures of F2L are drawn: isometric. */
const PITCH = Math.asin(Math.tan(Math.PI / 6));
const YAW: Record<F2lSlot, number> = {
  fr: -Math.PI / 4,
  fl: Math.PI / 4,
  br: (-3 * Math.PI) / 4,
  bl: (3 * Math.PI) / 4,
};
const views = new Map<F2lSlot, Quat>();
export function viewOf(set: string): Quat {
  const slot = slotOf(set as F2lSetId) ?? "fr";
  const view = views.get(slot) ?? fromYawPitch(YAW[slot], PITCH);
  views.set(slot, view);
  return view;
}

/** The cross from under the cube, where it can be seen whole once it is made. */
export const BELOW: Quat = fromYawPitch(-Math.PI / 4, -PITCH);
export const CROSS_PIECES = ["DF", "DR", "DB", "DL"] as const;

/** The pieces an F2L case speaks of: the two layers under the top, the pair with them. */
export const F2L_PIECES = [
  "DF",
  "DR",
  "DB",
  "DL",
  "FR",
  "FL",
  "BR",
  "BL",
  "DFR",
  "DFL",
  "DBR",
  "DBL",
] as const;
const CORNERS = ["UFR", "UFL", "UBR", "UBL"] as const;
const EDGES = ["UF", "UR", "UB", "UL"] as const;
export const TOP_PIECES: readonly string[] = [...CORNERS, ...EDGES];

/** What is left grey on the moving cube, as the flat pictures leave it. */
export function unsaidOf(set: TrainSet): Unsaid | undefined {
  if (keepsTurn(set)) return { pieces: F2L_PIECES };
  if (/^(oh-)?oll/.test(set)) return { topOnly: TOP_PIECES };
  if (set === "coll") return { topOnly: EDGES };
  return undefined;
}
