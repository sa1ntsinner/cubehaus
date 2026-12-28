import type { TrainerCaseData } from "@cubehaus/algs/trainer";

export { cellsIn } from "./alg-cells";

/**
 * A case's algorithms as one table (owner, 2026-12-22: "no unity, no symmetry"): the moves
 * stand in cells as wide as a move and a small gap, the same number to a line in every row
 * of the case. The turns before them, of the top and of the whole cube, are the first cells.
 */
export type AlgTable = {
  /** The longest name of a move: `R2` is two signs, a big cube's `3Rw'` four. */
  signs: number;
  /** How many cells the rows take. */
  rows: readonly number[];
};

/**
 * Read from every algorithm of the case, whichever is in use, so neither a press nor
 * opening the list moves anything. `movesOf` is a row as it is written with no choice made.
 */
export function algTable(
  { algs }: Pick<TrainerCaseData, "algs">,
  movesOf: (alg: TrainerCaseData["algs"][number]) => readonly string[],
): AlgTable {
  return {
    signs: Math.max(
      2,
      ...algs.flatMap((alg) => alg.moves.split(" ")).map((move) => move.length),
    ),
    rows: algs.map((alg) => movesOf(alg).length),
  };
}
