import { CROSS_MOVES, crossMove, SOLVED_CROSS } from "@cubehaus/cube/cross";

/**
 * A cross a few moves away from a cube whose cross is made, for the steps of the cross
 * (parts.ts): the moves that set it up, and the moves that make it again, the shortest
 * there are. No table is built: the crosses within three moves of a made one are few, and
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

const AXIS: Record<string, string> = {
  U: "y",
  D: "y",
  L: "x",
  R: "x",
  F: "z",
  B: "z",
};

/** The state a cross is in after `moves` from a made one. */
export const crossAfter = (moves: readonly string[]) =>
  moves.reduce(
    (state, move) => crossMove(state, CROSS_MOVES.indexOf(move)),
    SOLVED_CROSS,
  );

export function drawStep(moves: number, rng: () => number): CrossTask {
  // The first steps leave the back alone: every turn is on a face she sees.
  const pool = CROSS_MOVES.filter((move) => moves > 4 || !/^B/.test(move));
  for (;;) {
    const solution: string[] = [];
    while (solution.length < moves) {
      const move = pool[Math.floor(rng() * pool.length)] as string;
      const last = solution.at(-1);
      const before = solution.at(-2);
      if (last?.[0] === move[0]) continue;
      if (
        last &&
        before?.[0] === move[0] &&
        AXIS[last[0] as string] === AXIS[move[0] as string]
      )
        continue;
      solution.push(move);
    }
    // A turn of the top does nothing to a made cross, so it never ends one.
    const setup = inverse(solution);
    if (atLeast(crossAfter(setup), moves)) return { setup, solution };
  }
}
