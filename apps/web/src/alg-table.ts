import { startOf, type TrainerCaseData, yFoldOf } from "@cubehaus/algs/trainer";
import { algRows } from "./alg-list";
import { caseSetup } from "./alg-setup";

export { cellsIn } from "./alg-cells";

/**
 * A case's algorithms as one table (owner, 2026-12-22: "no unity, no symmetry"): a turn of
 * the whole cube before the moves has a column of its own, and the moves stand in cells as
 * wide as a move and a small gap, the same number to a line in every row of the case.
 */
export type AlgTable = {
  /** The rows start with turns of the whole cube: the column for them is there. */
  held: boolean;
  /** The longest name of a move: `R2` is two signs, a big cube's `3Rw'` four. */
  signs: number;
  /** How many cells the rows take. */
  rows: readonly number[];
  /** And the setups over them, one of which is in sight. */
  setups: readonly number[];
};

const isTurn = (move: string | undefined) => /^[xyz]/.test(move ?? "");

/** A turn of the cube before the moves apart from them; two and more stay among them. */
export function algParts(moves: string): { held: string; body: string[] } {
  const body = moves.split(/\s+/).filter(Boolean);
  const apart = body.length > 1 && isTurn(body[0]) && !isTurn(body[1]);
  return { held: apart ? (body.shift() as string) : "", body };
}

/**
 * Read from the rows a folded list shows with no choice made, so neither a press nor
 * opening the list moves anything.
 */
export function algTable(
  set: string,
  c: Pick<TrainerCaseData, "id" | "algs">,
  own: (moves: string) => boolean = () => false,
): AlgTable {
  const first = c.algs[0];
  const listed = first
    ? algRows(c.id, c.algs, first, (alg) => own(alg.moves)).folded.map(
        (row) => row.alg,
      )
    : [];
  const parts = listed.map((alg) => algParts(startOf(alg, yFoldOf(set)).moves));
  const held = parts.some((row) => row.held !== "");
  const setups = listed.map((alg) =>
    caseSetup(set, c, alg, (one) => own(one.moves)),
  );
  return {
    held,
    signs: Math.max(
      2,
      ...[...c.algs.map((alg) => alg.moves), ...setups]
        .flatMap((moves) => moves.split(" "))
        .map((move) => move.length),
    ),
    rows: parts.map((row) => row.body.length),
    setups: setups
      .map((moves) => moves.split(" ").filter(Boolean).length)
      .filter((n) => n > 0),
  };
}
