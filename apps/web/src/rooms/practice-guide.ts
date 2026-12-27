import { type CubeState, cubeState } from "@cubehaus/cube";
import { Astray } from "../input/cube-path";

/** Where a cube stands on its scramble: the move it is at, and the turn that leads back. */
export type Guide = {
  /** How many moves of the scramble are done; the move at this place is the one to make. */
  at: number;
  /** Off the scramble: the turn that undoes the last one. */
  undo?: string;
};

const words = (moves: string) => moves.split(/\s+/).filter(Boolean);
/** A turn as quarter turns of its own direction: `R2'` is `R'` twice. */
const quarters = (move: string) => {
  const one = `${move[0] ?? ""}${move.endsWith("'") ? "'" : ""}`;
  return move.includes("2") ? [one, one] : [one];
};
const keyOf = (state: CubeState) => Object.values(state).flat().join("");

/**
 * Follows a scramble turn by turn. `read` takes the turns made since the cube was last
 * solved and says the move it is at; a wrong turn is named with the turn that undoes it,
 * one after another, until the cube is back on the scramble.
 */
export function scrambleGuide(scramble: string) {
  const moves = words(scramble);
  const places = new Map<string, number>();
  let state = cubeState(3, "");
  for (const [i, move] of moves.entries()) {
    places.set(keyOf(state), i);
    // Half a half turn, either way round, is still at that move.
    if (move.includes("2"))
      for (const half of [move[0] ?? "", `${move[0]}'`])
        places.set(keyOf(cubeState(3, half, state)), i);
    state = cubeState(3, move, state);
  }
  places.set(keyOf(state), moves.length);
  return {
    count: moves.length,
    read(turns: string): Guide {
      let here = cubeState(3, "");
      let at = 0;
      let astray = new Astray();
      for (const quarter of words(turns).flatMap(quarters)) {
        here = cubeState(3, quarter, here);
        const place = places.get(keyOf(here));
        if (place === undefined) {
          astray.add(quarter);
          continue;
        }
        at = place;
        astray = new Astray();
      }
      const undo = astray.undo();
      return undo ? { at, undo } : { at };
    },
  };
}
