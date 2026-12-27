import {
  type FaceLetter,
  holdingFaces,
  renameTurns,
} from "@cubehaus/cube/holding";
import type { KPattern } from "cubing/kpuzzle";
import { same } from "../hardware/smart-cube";

/**
 * Following a scramble on a smart cube: every position on the way to it, and the way back
 * to it from a wrong turn. One piece for the timer, the room and every exercise.
 */

/** A position by its pieces alone: a centre's own turn does not count. */
export function keyOf(state: KPattern): string {
  return ["CORNERS", "EDGES"]
    .map((name) => {
      const orbit = state.patternData[name];
      if (!orbit) throw new Error("Missing 3x3 cubies");
      return String.fromCharCode(...orbit.pieces, ...orbit.orientation);
    })
    .join("");
}

export type CubePlace = {
  /** The turn to make next; null once the cube is scrambled. */
  next: string | null;
  /** How many moves of the scramble are done. */
  at: number;
  /** The letter on the screen of each face the cube names. */
  frame: Record<FaceLetter, FaceLetter>;
};
export type CubePath = ReadonlyMap<string, CubePlace>;

/**
 * The positions on the way to `scramble`, for the cube held each of these ways while it is
 * scrambled, the likeliest first. Prefixes include either way through a double. Index by
 * cubies, so commuting turns and alternative routes back to the path also work.
 */
export function pathFor(
  solved: KPattern,
  scramble: string,
  holdings: readonly string[],
): CubePath | null {
  const path = new Map<string, CubePlace>();
  for (const holding of holdings) {
    const faces = holdingFaces(holding);
    const frame = Object.fromEntries(
      Object.entries(faces).map(([a, b]) => [b, a]),
    ) as typeof faces;
    let state = solved;
    function add(position: KPattern, next: string | null, at: number) {
      const id = keyOf(position);
      if (!path.has(id) || (next === null && path.get(id)?.next !== null))
        path.set(id, { next, at, frame });
    }
    const moves = renameTurns(scramble, faces).split(" ");
    for (const [at, move] of moves.entries()) {
      add(state, move, at);
      if (move.endsWith("2"))
        for (const turn of [move.charAt(0), `${move[0]}'`])
          add(state.applyMove(turn), turn, at);
      state = state.applyMove(move);
    }
    if (same(state, solved)) return null;
    add(state, null, moves.length);
  }
  return path;
}

const OPPOSITE: Record<string, string> = {
  U: "D",
  D: "U",
  R: "L",
  L: "R",
  F: "B",
  B: "F",
};
/** Turns since the cube was last on the scramble, less those taken back. */
export class Astray {
  private kept: { face: string; n: number }[] = [];

  add(quarter: string) {
    const face = quarter[0] ?? "";
    const n = quarter.endsWith("'") ? 3 : 1;
    // Turns of opposite faces change places freely: R L R' is L.
    let i = this.kept.length - 1;
    if (this.kept[i]?.face === OPPOSITE[face]) i -= 1;
    const same = this.kept[i];
    if (same?.face !== face) {
      this.kept.push({ face, n });
      return;
    }
    same.n = (same.n + n) % 4;
    if (same.n === 0) this.kept.splice(i, 1);
  }

  /** The turn that takes the last one back. */
  undo(): string | undefined {
    return this.back()[0];
  }

  /** Every turn that leads back, the first to make first. */
  back(): string[] {
    return this.kept
      .map(({ face, n }) => `${face}${["", "'", "2", ""][n]}`)
      .reverse();
  }
}
