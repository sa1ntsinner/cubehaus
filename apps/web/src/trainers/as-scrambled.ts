import {
  type F2lSetId,
  type Start,
  slotOf,
  U_TURN,
} from "@cubehaus/algs/trainer";
import { type CubeState, cubeState } from "@cubehaus/cube";
import { plainSet, type TrainSet } from "../train-state";
import { leadFor } from "./drill-resume";

const alike = (faces: readonly string[]) =>
  faces.every((face) => face === faces[0]);
const SIDES = ["F", "R", "B", "L"] as const;
/** The two layers under the top, whichever way the cube was turned over the moves. */
const pairsIn = (cube: CubeState) =>
  alike(cube.D) && SIDES.every((side) => alike(cube[side].slice(3)));

/** What a set's algorithm makes of the cube; null for a set not told here. */
function goalOf(set: TrainSet): ((cube: CubeState) => boolean) | null {
  if (slotOf(set as F2lSetId) !== null) return pairsIn;
  const plain = plainSet(set);
  if (plain === "oll") return (cube) => pairsIn(cube) && alike(cube.U);
  if (plain === "pll")
    return (cube) =>
      pairsIn(cube) &&
      alike(cube.U) &&
      SIDES.every((side) => alike(cube[side].slice(0, 3)));
  return null;
}

/**
 * How the case lies on a cube this scramble was made on, in quarter turns of the top from
 * its own picture: the one its algorithm solves it from. Null where that is not told.
 */
export function laidAt(
  set: TrainSet,
  scramble: string,
  start: Start,
): number | null {
  const goal = goalOf(set);
  if (!goal) return null;
  const cube = cubeState(3, scramble);
  const at = U_TURN.findIndex((_, turns) =>
    goal(cubeState(3, `${leadFor(start, turns)} ${start.moves}`, cube)),
  );
  return at < 0 ? null : at;
}
