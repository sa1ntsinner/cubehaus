import type { CubeState, Face } from "@cubehaus/cube";
import {
  byCentres,
  CORNER_NAMES,
  crossSolved,
  EDGE_NAMES,
  findPiece,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import type { TrainSet } from "../train-state";

/**
 * When an exercise is done, read from the stickers of the cube in the person's hands, in
 * the letters of its own scramble (the last layer on U). The top may still stand turned:
 * the algorithm is over then, whether or not its last turn of the top was made.
 */
export type Goal = (state: CubeState) => boolean;

const SIDES: readonly Face[] = ["L", "F", "R", "B"];
const one = (stickers: readonly Face[]) =>
  stickers.every((sticker) => sticker === stickers[0]);

const lowerDone: Goal = (state) =>
  crossSolved(state) && slotsSolved(state).length === 4;
const topDone: Goal = (state) => one(state.U);
const cornersUp: Goal = (state) =>
  [0, 2, 4, 6, 8].every((at) => state.U[at] === state.U[4]);
/** The corners of the top stand right to one another: each side's two are one colour. */
const cornersHome: Goal = (state) =>
  cornersUp(state) && SIDES.every((side) => state[side][0] === state[side][2]);

export const solvedGoal: Goal = (state) =>
  (Object.keys(state) as Face[]).every((face) => one(state[face]));
const layerGoal: Goal = (state) =>
  lowerDone(state) &&
  topDone(state) &&
  SIDES.every((side) => one(state[side].slice(0, 3)));

/** The cross of the `bottom` colour is made; with `pair`, one of its pairs with it. */
export const crossGoal =
  (pair: boolean, bottom: Face = "D"): Goal =>
  (state) => {
    const own = byCentres(state);
    const home = (piece: string) => findPiece(own, piece).home;
    const on = (names: readonly string[]) =>
      names.filter((name) => name.includes(bottom));
    return (
      on(EDGE_NAMES).every(home) &&
      (!pair ||
        on(CORNER_NAMES).some((corner) => {
          const [a = "", b = ""] = corner.replace(bottom, "");
          return (
            home(corner) &&
            EDGE_NAMES.some((e) => e.includes(a) && e.includes(b) && home(e))
          );
        }))
    );
  };

/**
 * What the cases of a set come to, or null for a set a 3×3 cube cannot tell the end of (the
 * other puzzles, and Roux's, whose blocks stand where no slot is).
 */
export function goalOf(set: TrainSet): Goal | null {
  if (/^(two|four|five)-/.test(set) || set === "cmll" || set === "sb")
    return null;
  if (/^(oh-)?pll/.test(set) || /^zbll/.test(set)) return layerGoal;
  if (/^(oh-)?oll(-right)?$/.test(set) || set === "vls")
    return (state) => lowerDone(state) && topDone(state);
  if (set === "coll" || set === "ollcp")
    return (state) =>
      lowerDone(state) &&
      cornersHome(state) &&
      (set === "coll" || topDone(state));
  if (/^ls-/.test(set)) return (state) => lowerDone(state) && cornersUp(state);
  if (/^f2l/.test(set)) return lowerDone;
  return null;
}
