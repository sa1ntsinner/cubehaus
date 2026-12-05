/**
 * A scramble the person brings: typed, or pasted from a competition's sheet, a video or
 * another app. It is read move by move into the engine's notation, and every word that
 * is no move of the cube is named, so the screen can say which one it is.
 */
import { canonicalMove } from "./reconstruction";

export interface ScrambleReading {
  /** The moves in the engine's notation, one space apart: what the cube is turned by. */
  scramble: string;
  /** The words that are no move of this cube, as written, each once, in order. */
  invalid: string[];
}

/** A label some tools write before the moves: `Scramble:`, `Скрамбл:`. */
const LABEL = /^\s*(scramble|скрамбл)\s*[:：]/i;

function words(text: string): string[] {
  return text
    .split(/\r\n?|\n/)
    .map((line) => line.replace(LABEL, ""))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean);
}

export function readScramble(text: string, size: number): ScrambleReading {
  const moves: string[] = [];
  const invalid: string[] = [];
  for (const word of words(text)) {
    const move = canonicalMove(word, size);
    if (move !== undefined) moves.push(move);
    else if (!invalid.includes(word)) invalid.push(word);
  }
  return { scramble: moves.join(" "), invalid };
}

/** The WCA's 6×6 scramble is 80 moves and its 7×7 one 100; 4×4 about 45, 5×5 60. */
const SIX_OR_SEVEN = 90;
const FOUR_OR_FIVE = 52;
/** A 2×2 scramble is a short run of R, U and F alone. */
const TWO_MOST = 13;

/**
 * Which cube a scramble is most likely for, from the moves it uses and its length, as
 * the WCA's scramblers write them: three-layer turns for a 6×6 or a 7×7, wide turns for
 * a 4×4 or a 5×5, R U F alone in a short run for a 2×2. Nothing when it has no moves.
 */
export function guessCubeSize(text: string): number | undefined {
  const moves = words(text).flatMap((word) => canonicalMove(word, 7) ?? []);
  if (moves.length === 0) return;
  if (moves.some((move) => /^[3-9]/.test(move)))
    return moves.length > SIX_OR_SEVEN ? 7 : 6;
  if (moves.some((move) => /^\d*[URFLDB]w/.test(move)))
    return moves.length > FOUR_OR_FIVE ? 5 : 4;
  if (moves.length <= TWO_MOST && moves.every((move) => /^[RUF]/.test(move)))
    return 2;
  return 3;
}
