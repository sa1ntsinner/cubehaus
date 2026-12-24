import {
  CROSS_MOVES,
  CROSS_STATES,
  crossMove,
  SOLVED_CROSS,
} from "@cubehaus/cube/cross";

/**
 * A cross a few moves away from a cube whose cross is made, for the steps of the cross
 * (parts.ts): moves that leave it, and moves that make it again, the shortest there are.
 * No table is built: the crosses within three moves of a made one are few, and
 * a cross that no two moves bring among them is at least six away.
 */
export type CrossTask = { setup: string[]; solution: string[] };

const near: Set<number>[] = [];
function within(moves: number): Set<number> {
  if (near.length === 0) near.push(new Set([SOLVED_CROSS]));
  while (near.length <= moves) {
    const all = new Set(near.at(-1));
    for (const state of near.at(-1) as Set<number>)
      for (let move = 0; move < CROSS_MOVES.length; move++)
        all.add(crossMove(state, move));
    near.push(all);
  }
  return near[moves] as Set<number>;
}
/** Whether no cross of fewer than `moves` moves (at most 6) makes this one. */
export function atLeast(state: number, moves: number): boolean {
  const less = moves - 1;
  const half = Math.min(3, less);
  const known = within(half);
  let open = new Set([state]);
  if (known.has(state)) return false;
  for (let step = 0; step < less - half; step++) {
    const next = new Set<number>();
    for (const at of open)
      for (let move = 0; move < CROSS_MOVES.length; move++) {
        const to = crossMove(at, move);
        if (known.has(to)) return false;
        next.add(to);
      }
    open = next;
  }
  return true;
}

export const back = (move: string) =>
  move.endsWith("2")
    ? move
    : move.endsWith("'")
      ? move.slice(0, -1)
      : `${move}'`;
export const inverse = (moves: readonly string[]) =>
  [...moves].reverse().map(back);

/** The state a cross is in after `moves` from a made one. */
export const crossAfter = (moves: readonly string[]) =>
  moves.reduce(
    (state, move) => crossMove(state, CROSS_MOVES.indexOf(move)),
    SOLVED_CROSS,
  );

/** A way of so many moves back to a made cross, any of them; null where there is none. */
function wayBack(
  state: number,
  moves: number,
  pool: readonly string[],
  rng: () => number,
  last = "",
): string[] | null {
  if (moves === 0) return state === SOLVED_CROSS ? [] : null;
  const start = Math.floor(rng() * pool.length);
  for (let i = 0; i < pool.length; i++) {
    const move = pool[(start + i) % pool.length] as string;
    if (move[0] === last[0]) continue;
    const to = crossMove(state, CROSS_MOVES.indexOf(move));
    if (moves <= 4 && !within(moves - 1).has(to)) continue;
    const rest = wayBack(to, moves - 1, pool, rng, move);
    if (rest) return [move, ...rest];
  }
  return null;
}

/**
 * One of the crosses that many moves from made, each as likely as any other, with a
 * shortest way to make it. `setup` only says which cross it is: what a person is given is
 * a random scramble that leaves it (scramble/setups.ts).
 */
export function drawStep(moves: number, rng: () => number): CrossTask {
  // The first steps leave the back alone: every turn is on a face she sees.
  const pool = CROSS_MOVES.filter((move) => moves > 4 || !/^B/.test(move));
  for (;;) {
    const state = Math.floor(rng() * CROSS_STATES);
    // Most states are too far away, and for a few moves that is known at once.
    if (moves <= 3 && !within(moves).has(state)) continue;
    if (!atLeast(state, moves)) continue;
    const solution = wayBack(state, moves, pool, rng);
    if (solution) return { setup: inverse(solution), solution };
  }
}
