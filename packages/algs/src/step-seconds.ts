import type { Style } from "./base";
import { type ScoreSet, scoreExecution } from "./execution";

/**
 * The execution model's time and turn count for any moves made as one step of a solve
 * (a person's own pair, OLL or PLL from a typed reconstruction), weighed as the base
 * weighs its own options for that step (`ranked`, `rankPairs`), so the two compare.
 * Whole-cube turns are not counted as turns.
 */
export function stepSeconds(
  moves: string,
  set: ScoreSet,
  style: Style = "fast",
): { seconds: number; turns: number } {
  const turns = moves
    .split(/\s+/)
    .filter((move) => move && !/^[xyz]/.test(move)).length;
  if (turns === 0) return { seconds: 0, turns: 0 };
  const profile =
    style === "oh-left"
      ? "oh-oll"
      : style === "oh-right"
        ? "oh-oll-right"
        : set;
  const { seconds } = scoreExecution(moves, {
    set: profile,
    before: 0,
    after: 0,
  });
  return { seconds, turns };
}
