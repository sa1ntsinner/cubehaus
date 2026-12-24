import { cubeState } from "@cubehaus/cube";
import { unsaidMask } from "../scramble/unsaid";
import { CROSS_PIECES } from "./case-moves";

const AT = { U: 0, L: 9, F: 18, R: 27 } as const;
/** The cube after some moves from above its front right corner, only the cross in colour. */
export function saying(moves: string): string {
  const state = cubeState(3, moves);
  const quiet = unsaidMask(state, { pieces: CROSS_PIECES });
  return (["U", "F", "R"] as const)
    .map((face) =>
      state[face].map((c, i) => (quiet[AT[face] + i] ? "x" : c)).join(""),
    )
    .join("");
}
