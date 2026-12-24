import { cubeState } from "@cubehaus/cube";
import { randomTurns } from "@cubehaus/cube/plan";
import { tidy } from "@cubehaus/cube/turns";
import { applyTwo, SOLVED, type Two } from "./two";
import { composeTwo, HOLDS, inverseTwo } from "./two-cases";
import { indexOf, step, TWO_MOVES } from "./two-search";

/**
 * Random scrambles of the 2×2 that leave one case, in R, U and F as its own scrambles are
 * written. Every state is at most eleven turns from solved, so no table of them all is
 * built: the states five turns from solved are kept, and random turns from the other end
 * soon meet them.
 */
const NEAR = 5;
let near: Map<number, number> | undefined;
/** Every state at most five turns from solved, with its distance. */
function nearSolved(): Map<number, number> {
  if (near) return near;
  near = new Map([[indexOf(SOLVED), 0]]);
  let edge = [...near.keys()];
  for (let depth = 1; depth <= NEAR; depth++) {
    const next: number[] = [];
    for (const state of edge)
      for (let move = 0; move < TWO_MOVES.length; move++) {
        const to = step(state, move);
        if (near.has(to)) continue;
        near.set(to, depth);
        next.push(to);
      }
    edge = next;
  }
  return near;
}

const mixed = <T>(list: readonly T[], rng: () => number): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};
const MOVES = TWO_MOVES.map((_, i) => i);
/** The same side turned back: the amounts stand as a quarter, two, and one back. */
const taken = (move: number) => move + 2 - 2 * (move % 3);

/**
 * A way back to solved of so many random turns and then five more, or null when no such
 * way was met. It need not be the shortest: a state three turns from solved has ways of
 * nine like any other.
 */
function wayBack(
  state: number,
  turns: number,
  rng: () => number,
): number[] | null {
  const known = nearSolved();
  const home = (at: number): number[] => {
    const left = known.get(at) as number;
    if (left === 0) return [];
    const move = mixed(MOVES, rng).find(
      (one) => known.get(step(at, one)) === left - 1,
    ) as number;
    return [move, ...home(step(at, move))];
  };
  const reach = (at: number, left: number, last: number): number[] | null => {
    if (left === 0) return known.get(at) === NEAR ? home(at) : null;
    for (const move of mixed(MOVES, rng)) {
      const side = Math.floor(move / 3);
      if (side === last) continue;
      const rest = reach(step(at, move), left - 1, side);
      if (rest) return [move, ...rest];
    }
    return null;
  };
  return reach(state, turns, -1);
}

/** An ordinary scramble of the 2×2 is about eleven turns. */
export const TWO_LENGTH = { least: 10, most: 11 } as const;

/** The state held as it is, in the colours of a cube whose back left bottom is home. */
function recoloured(state: Two): Two {
  const own = HOLDS.map((hold) => composeTwo(hold, state)).find(
    (held) => held.cp[6] === 6 && held.co[6] === 0,
  );
  if (!own) throw new RangeError("No colours put the back left bottom home");
  return own;
}

/** The ways to hold a cube. */
const HELD = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);
/** The whole cube turned is both its layers turned. */
const WHOLE: Record<string, string> = { x: "R L'", y: "U D'", z: "F B'" };
const inTurns = (moves: string) =>
  moves
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((move) => {
      const both = WHOLE[move[0] as string];
      if (!both) return [move];
      const times = move.endsWith("2") ? 2 : move.endsWith("'") ? 3 : 1;
      return Array.from({ length: times }, () => both);
    })
    .join(" ");

/** How a cube is held so that the moves end with it upright: the 3×3's centres tell. */
const heldFor = (moves: string) => {
  const hold = HELD.find((one) => {
    const { U, F } = cubeState(3, `${one} ${moves}`);
    return U[4] === "U" && F[4] === "F";
  });
  if (hold === undefined)
    throw new RangeError(`${moves} ends between two holds`);
  return hold;
};

/**
 * A state that shows the same case as `moves` make. `order` is for a case of colours on
 * the top and the bottom alone: the pieces of each layer in any order. Any other case is
 * those very pieces; what is drawn is the turn of the top it ends with.
 */
export function twoLike(moves: string, order: boolean, rng: () => number): Two {
  // The last layer is turned where it stands before the moves, whichever side that is.
  const top = ["", "U", "U2", "U'"][Math.floor(rng() * 4)] as string;
  const state = recoloured(
    applyTwo(SOLVED, inTurns(`${top} ${heldFor(moves)} ${moves}`)),
  );
  if (!order) return state;
  const cp = [...state.cp];
  for (const some of [
    [0, 1, 2, 3],
    [4, 5, 7],
  ]) {
    const places = cp.flatMap((piece, at) =>
      some.includes(piece) ? [at] : [],
    );
    const pieces = mixed(some, rng);
    for (const [k, at] of places.entries()) cp[at] = pieces[k] as number;
  }
  return { cp, co: [...state.co] };
}

/** A scramble of ordinary length to the state: two random turns, then a way on. */
export function twoScramble(state: Two, rng: () => number): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const opening = randomTurns(6, rng)
      .filter((turn) => /[RUF]/.test(turn))
      .slice(0, 2);
    if (opening.length < 2 || !tidy(opening)) continue;
    // What is left to do after the opening, as a state of its own.
    const from = opening.reduce((at, turn) => applyTwo(at, turn), SOLVED);
    const way = wayBack(
      indexOf(composeTwo(inverseTwo(from), state)),
      TWO_LENGTH.most - 2 - NEAR - Math.floor(rng() * 2),
      rng,
    );
    if (!way) continue;
    const turns = [
      ...opening,
      ...way.toReversed().map((move) => TWO_MOVES[taken(move)] as string),
    ];
    if (turns.length >= TWO_LENGTH.least && tidy(turns)) return turns.join(" ");
  }
  throw new Error("No scramble of ordinary length");
}
