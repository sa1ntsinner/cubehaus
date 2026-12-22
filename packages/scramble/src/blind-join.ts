import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle } from "cubing/kpuzzle";
import { axisOf, mergeTurns } from "./rewrite";

// A blindfolded scramble is a scramble and then up to two wide turns that set a random
// orientation. On a 3x3x3 "L Rw'" is only a rotation: the last turn undoes itself in the
// wide one, and on a 5x5x5 "Lw 3Rw'" does the same. So the scramble must not end on the
// axis of the first wide turn. The wide turns are never drawn again or changed because of
// the scramble before them: that would make some orientations rarer than others.

/** The scramble and its orientation turns: 3x3x3 "Rw", 5x5x5 "3Rw". */
export function splitOrientation(
  scramble: string,
  wide: RegExp,
): { body: string[]; suffix: string[] } {
  const moves = scramble.split(/\s+/).filter(Boolean);
  let end = moves.length;
  while (end > 0 && wide.test(moves[end - 1] as string)) end--;
  return { body: moves.slice(0, end), suffix: moves.slice(end) };
}

const joins = (body: string[], suffix: string[]) =>
  axisOf(suffix[0]) !== undefined && axisOf(body.at(-1)) === axisOf(suffix[0]);

const wide3 = /^[UDFBLR]w/;
const wide5 = /^3[UDFBLR]w/;

/**
 * 3x3x3: the same random state, written so that it ends on another axis. Drawing a new
 * state instead would favour the states whose solutions happen to end well.
 */
export async function withoutJoin3(
  scramble: string,
  kpuzzle: KPuzzle,
  solve: (pattern: KPattern) => Promise<Alg>,
  random: () => number = Math.random,
): Promise<string> {
  const { body, suffix } = splitOrientation(scramble, wide3);
  if (!joins(body, suffix)) return scramble;
  const state = kpuzzle.defaultPattern().applyAlg(body.join(" "));
  // The last turn is chosen first, then the way to the state just before it is found.
  // A state with a short solution keeps leading back to its old ending, so after a few
  // tries more of the ending is chosen.
  for (let tries = 0; ; tries++) {
    const ending = randomEnding(
      1 + Math.floor(tries / 8),
      axisOf(suffix[0]),
      random,
    );
    const before = state.applyAlg(new Alg(ending.join(" ")).invert());
    const start = mergeTurns((await solve(before)).invert().toString())
      .split(" ")
      .filter(Boolean);
    if (axisOf(start.at(-1)) !== axisOf(ending[0]))
      return [...start, ...ending, ...suffix].join(" ");
  }
}

/** Random turns, each on another axis than the next; the last one not on `avoid`. */
function randomEnding(
  length: number,
  avoid: string | undefined,
  random: () => number,
): string[] {
  const ending: string[] = [];
  let next = avoid;
  while (ending.length < length) {
    const faces = [..."UDFBLR"].filter((face) => axisOf(face) !== next);
    const face = faces[Math.floor(random() * faces.length)] as string;
    ending.unshift(face + ["", "2", "'"][Math.floor(random() * 3)]);
    next = axisOf(face);
  }
  return ending;
}

/**
 * 5x5x5: its scramble is a row of random turns, not a random state, so the row is drawn
 * again until it ends on another axis. The first orientation drawn is kept.
 */
export async function withoutJoin5(
  draw: () => Promise<string>,
): Promise<string> {
  let { body, suffix } = splitOrientation(await draw(), wide5);
  while (joins(body, suffix)) body = splitOrientation(await draw(), wide5).body;
  return [...body, ...suffix].join(" ");
}
