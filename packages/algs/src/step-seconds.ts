import type { Entry, LibrarySet, Style } from "./base";
import { type ScoreSet, scoreExecution } from "./execution";
import { normalize } from "./pair-state";
import { startOf, U_TURN } from "./start";

export { executionId } from "./family";

/** The U turn from the case picture, including for a reconstruction or pasted choice. */
export async function pictureAngle(
  set: LibrarySet,
  entry: Entry,
  moves: string,
) {
  const word = normalize(moves);
  if (!word) return -1;
  const { pictureSetup } = await import("./classify");
  return pictureSetup(set, entry, word).catch(() => -1);
}

/** Set up just the difference between the reconstruction's angle and the algorithm's. */
export function layerStep(
  set: LibrarySet,
  moves: string,
  angle: number,
  from: number,
) {
  const before = (angle + 4 - from) % 4;
  const { seconds } = scoreExecution(moves, { set, before, after: 0 });
  const start = startOf({ moves, auf: before }, "none");
  return {
    moves: [U_TURN[start.turns], start.moves].filter(Boolean).join(" "),
    seconds,
  };
}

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
