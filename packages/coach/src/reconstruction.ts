import { parseReconstruction, stepOf } from "@cubehaus/cube";

export type WrittenSolve = {
  moves: string[];
  /** Half-open move ranges, including zero-length labels for skips. */
  labels: { from: number; to: number; label: string; step: string | null }[];
  invalid: { line: number; text: string }[];
};

export function readReconstruction(text: string): WrittenSolve {
  const { steps, lines, tokens } = parseReconstruction(text, 3);
  return {
    moves: steps.map((s) => s.move),
    labels: lines.flatMap(({ from, to, comment }) =>
      comment ? [{ from, to, label: comment, step: stepOf(comment) }] : [],
    ),
    invalid: tokens.flatMap(({ kind, line, text }) =>
      kind === "invalid" ? [{ line: line + 1, text }] : [],
    ),
  };
}

export function checkedMoves(text: string) {
  const { moves, invalid } = readReconstruction(text);
  if (invalid.length) throw new RangeError(`Invalid move: ${invalid[0]?.text}`);
  return moves;
}
