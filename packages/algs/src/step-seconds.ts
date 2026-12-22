import type { CubeState } from "@cubehaus/cube";
import {
  fromKey,
  llKey,
  turnAfter,
  turnBefore,
} from "@cubehaus/scramble/last-layer-state";
import type { Entry, LibrarySet, Style } from "./base";
import { type ScoreSet, scoreExecution } from "./execution";
import { normalize } from "./pair-state";
import { startOf, U_TURN } from "./start";
import { topOf } from "./state-cases";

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

/**
 * Set up just the difference between the reconstruction's angle and the algorithm's. A
 * symmetric case stands at several angles at once (`layerAngles`): the quickest is taken.
 */
export function layerStep(
  set: LibrarySet,
  moves: string,
  angle: number,
  from: readonly number[],
) {
  const [{ before, seconds }] = from
    .map((at) => (angle + 4 - at) % 4)
    .sort((a, b) => a - b)
    .map((before) => ({
      before,
      seconds: scoreExecution(moves, { set, before, after: 0 }).seconds,
    }))
    .sort((a, b) => a.seconds - b.seconds) as [
    { before: number; seconds: number },
  ];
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

/**
 * A person's own OLL or PLL, weighed as `layerStep` weighs the base's: the turn of the top
 * that starts it is its setup, so `U x R' ...` pays for the rotation what `x R' ...` does.
 */
export function layerSeconds(set: LibrarySet, moves: string) {
  const [, turn, rest] = /^(U2?'?) ((?!U).+)$/.exec(moves) ?? [];
  if (!turn || !rest) return stepSeconds(moves, set).seconds;
  const before = turn.includes("2") ? 2 : turn.endsWith("'") ? 3 : 1;
  return scoreExecution(rest, { set, before, after: 0 }).seconds;
}

/** Turns from the catalogue picture to an actual last-layer position: every one that
 * fits, as a symmetric case looks the same from two or four sides. OLL ignores
 * permutation. For PLL a final AUF can rename every piece. */
export function layerAngles(
  set: "oll" | "pll",
  entry: Entry,
  start: CubeState,
): number[] {
  const top = topOf(start);
  if (!top) return [];
  const angles: number[] = [];
  let picture = fromKey(entry.state);
  for (let angle = 0; angle < 4; angle++) {
    if (set === "oll") {
      if (
        picture.eo.every((v, i) => v === top.eo[i]) &&
        picture.co.every((v, i) => v === top.co[i])
      )
        angles.push(angle);
    } else {
      let adjusted = picture;
      for (let end = 0; end < 4; end++) {
        if (llKey(adjusted) === llKey(top)) {
          angles.push(angle);
          break;
        }
        adjusted = turnBefore(adjusted);
      }
    }
    picture = turnAfter(picture);
  }
  return angles;
}
