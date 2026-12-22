import type { CubeState } from "@cubehaus/cube";
import { byCentres, crossSolved, slotsSolved } from "@cubehaus/cube/pieces";
import {
  type LastLayer,
  lastLayerIds,
  solvedLastLayer,
} from "@cubehaus/scramble/last-layer-state";
import type { Style } from "./base";

import { handSet } from "./hand";

export { handSet } from "./hand";

// Inverse of stickersOf. Read the U sticker's position for the orientation,
// then the next sticker clockwise for the piece, in UF UR UB UL order.
const places = [
  ["F", "R", 7, 8],
  ["R", "B", 5, 2],
  ["B", "L", 1, 0],
  ["L", "F", 3, 6],
] as const;
const skips = lastLayerIds(solvedLastLayer());

export function topOf(state: CubeState): LastLayer | null {
  const cube = byCentres(state);
  if (!crossSolved(cube) || slotsSolved(cube).length !== 4) return null;
  const ep: number[] = [],
    eo: number[] = [],
    cp: number[] = [],
    co: number[] = [];
  for (const [side, next, e, c] of places) {
    const edge = [cube.U[e], cube[side][1]];
    const corner = [cube.U[c], cube[next][0], cube[side][2]];
    const flip = edge.indexOf("U"),
      twist = corner.indexOf("U");
    eo.push(flip);
    ep.push("FRBL".indexOf(edge[1 - flip] as string));
    co.push(twist);
    cp.push("FRBL".indexOf(corner[(twist + 2) % 3] as string));
  }
  return { ep, eo, cp, co };
}

/** The base ids at this grip with the cross on D. Skips have no algorithm. */
export function readLastLayer(state: CubeState, style: Style = "fast") {
  const top = topOf(state);
  if (!top) return null;
  const ids = lastLayerIds(top);
  const forHand = (step: "oll" | "pll") => {
    const id = ids[step];
    return !id || id === skips[step]
      ? null
      : id.replace(step, handSet(step, style));
  };
  return {
    oll: forHand("oll"),
    pll: forHand("pll"),
    coll: ids.coll,
    zbll: ids.zbll === skips.zbll ? null : ids.zbll,
  };
}
