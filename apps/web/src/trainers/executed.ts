import { outerTurns, regrip, SPINS } from "@cubehaus/coach/grip";

/**
 * What the hands did against the case's algorithms (DESIGN.md section 14c). A smart cube
 * tells its outer turns alone, so an algorithm is read as those (`outerTurns`: a wide turn
 * is the opposite face's, a slice two), from any of the four fronts, and with whatever
 * turn of the top stood before and after it.
 */
export type Executed = {
  /** The algorithm turned, or the one it began as; null where none is near. */
  alg: string | null;
  /**
   * `clean`: turn for turn. `corrected`: a wrong turn was taken back on the way.
   * `astray`: turns were taken back and it was finished another way. One turned right
   * through that is not among `algs` is somebody's own algorithm, and `unknown`.
   */
  how: "clean" | "corrected" | "astray" | "unknown";
  /** `corrected`, `astray`: the move of `alg` it went wrong at, counted from 0. */
  at: number | null;
};

type Turn = { face: string; n: number };
const parallel = (a: string, b: string) =>
  ["UD", "FB", "RL"].some((axis) => axis.includes(a) && axis.includes(b));
const turnOf = (move: string): Turn => ({
  face: move[0] as string,
  n: move.includes("2") ? 2 : move.endsWith("'") ? 3 : 1,
});

/** Turns joined face by face, opposite faces in one order, what was taken back left out. */
function joined(moves: readonly string[]): Turn[] {
  const out: Turn[] = [];
  for (const move of moves) {
    const { face, n } = turnOf(move);
    let i = out.length - 1;
    while (
      i >= 0 &&
      out[i]?.face !== face &&
      parallel(out[i]?.face ?? "", face)
    )
      i--;
    const same = out[i];
    if (same?.face !== face) {
      out.push({ face, n });
      continue;
    }
    same.n = (same.n + n) % 4;
    if (same.n === 0) out.splice(i, 1);
  }
  for (let i = 1; i < out.length; i++) {
    const [a, b] = [out[i - 1] as Turn, out[i] as Turn];
    if (parallel(a.face, b.face) && a.face > b.face) {
      out[i - 1] = b;
      out[i] = a;
    }
  }
  return out;
}
/** Without the turn of the top at either end. */
function core(turns: readonly Turn[]): Turn[] {
  const from = turns[0]?.face === "U" ? 1 : 0;
  const to = turns.length > from && turns.at(-1)?.face === "U" ? -1 : undefined;
  return turns.slice(from, to);
}
const text = (turns: readonly Turn[]) =>
  turns.map(({ face, n }) => `${face}${n}`).join(" ");
const count = (turns: readonly Turn[]) =>
  turns.reduce((sum, { n }) => sum + (n === 2 ? 2 : 1), 0);
const quarters = (moves: readonly string[]) =>
  moves.reduce((sum, move) => sum + (move.includes("2") ? 2 : 1), 0);

/** The turns between the first and the last that are not the top's alone. */
function within(moves: readonly string[]): readonly string[] {
  const own = (move: string) => move[0] !== "U";
  return moves.slice(moves.findIndex(own), moves.findLastIndex(own) + 1);
}

/** `algs`: the case's, the person's own first. */
export function executed(
  turns: readonly string[],
  algs: readonly string[],
): Executed {
  const none: Executed = { alg: null, how: "unknown", at: null };
  // How the top is brought round before and after is nobody's mistake.
  const moves = within(turns);
  if (moves.length === 0) return none;
  const made = joined(moves);
  const mine = core(joined(turns));
  let near: { alg: string; same: number; moves: readonly string[] } | null =
    null;
  for (const alg of algs) {
    const own = alg.split(/\s+/).filter(Boolean);
    let plain: string[];
    try {
      plain = outerTurns(own);
    } catch {
      continue;
    }
    for (const spin of SPINS) {
      const whole = core(joined(regrip(plain, spin)));
      if (text(whole) === text(mine)) {
        // Turned back and forth on the way: more quarter turns than there are in it.
        // Some algorithms do that themselves.
        const inside = within(plain);
        const extra =
          quarters(moves) -
          count(made) -
          (quarters(inside) - count(joined(inside)));
        if (extra < 2) return { alg, how: "clean", at: null };
        return {
          alg,
          how: "corrected",
          at: placeOf(own, spin, wentBack(moves)),
        };
      }
      let same = 0;
      while (
        same < whole.length &&
        same < mine.length &&
        whole[same]?.face === mine[same]?.face &&
        whole[same]?.n === mine[same]?.n
      )
        same++;
      if (!near || same > near.same) near = { alg, same, moves: own };
    }
  }
  if (quarters(moves) - count(made) < 2) return none;
  // Fewer than three turns alike say nothing of which algorithm was meant.
  if (!near || near.same < 3) return none;
  return {
    alg: near.alg,
    how: "astray",
    at: moveAfter(near.moves, near.same),
  };
}

/** How many turns had been made, taken-back ones left out, when one was first undone. */
function wentBack(moves: readonly string[]): readonly string[] {
  for (let i = 1; i < moves.length; i++) {
    const before = quarters(moves.slice(0, i));
    const now = count(joined(moves.slice(0, i + 1)));
    if (now < before) return moves.slice(0, i - 1);
  }
  return moves;
}
/** The move of `own` that comes after as many turns as `made` holds. */
function placeOf(
  own: readonly string[],
  spin: string,
  made: readonly string[],
) {
  const done = core([...joined(made), { face: "U", n: 1 }]);
  for (let i = own.length; i > 0; i--) {
    const upTo = core([
      ...joined(regrip(outerTurns(own.slice(0, i)), spin)),
      { face: "U", n: 1 },
    ]);
    if (text(upTo) === text(done)) return Math.min(i, own.length - 1);
  }
  return 0;
}
/** The written move the turn after `same` joined turns belongs to. */
function moveAfter(own: readonly string[], same: number) {
  for (let i = 1; i <= own.length; i++) {
    const turns = joined(outerTurns(own.slice(0, i)));
    const lead = turns[0]?.face === "U" ? 1 : 0;
    if (turns.length - lead > same) return i - 1;
  }
  return own.length - 1;
}
