import { type ScoreSet, scoreExecution } from "./execution";
import { turnsId } from "./family";

/** A writing of the case and the solvers who used it. */
export type Use = { moves: string; solvers: number };

/** How many solvers turn the same faces as a writing does. */
export type Used = {
  /** Surely this many: one solver may stand under two spellings of the same turns. */
  least: (moves: string) => number;
  /** At most this many. */
  most: (moves: string) => number;
};
/** Each list holds other people: a left-handed solver is not in the right-handed one. */
export function counter(...lists: readonly (readonly Use[])[]): Used {
  const least = new Map<string, number>();
  const most = new Map<string, number>();
  for (const uses of lists) {
    const here = new Map<string, number>();
    for (const { moves, solvers } of uses) {
      const id = turnsId(moves);
      here.set(id, Math.max(here.get(id) ?? 0, solvers));
      most.set(id, (most.get(id) ?? 0) + solvers);
    }
    for (const [id, n] of here) least.set(id, (least.get(id) ?? 0) + n);
  }
  return {
    least: (moves) => least.get(turnsId(moves)) ?? 0,
    most: (moves) => most.get(turnsId(moves)) ?? 0,
  };
}

/** A writing needs this many solvers to take the star, */
export const MIN_SOLVERS = 5;
/** this many times as many as the star has, */
export const TIMES_STAR = 2;
/** and to cost at most this much more than the star. */
export const USED_MARGIN = 0.1;
/** Where no solver uses the star at all and this many use the other, */
export const SURE_SOLVERS = 10;
/** it may cost this much more. */
export const SURE_MARGIN = 0.15;

/** A single solver settles nothing: a tie needs one more. */
export const TIE_SOLVERS = 2;

/**
 * The model's seconds, averaged over the four angles the case can come at. The saved
 * picture stands at one of them, which favours whichever writing it was drawn for.
 */
export function anyAngle(set: ScoreSet, moves: string) {
  const word = moves
    .replace(/^(?:U[2']? )+/, "")
    // `d` is an adjustment and a grip.
    .replace(/^d([2']?) /, (_, p) => `y${p === "2" ? "2" : p ? "" : "'"} `);
  return scoreExecution(word, { set }).seconds;
}

/**
 * The star that solvers would pick, out of a case's writings in their order. `next` are
 * those that earned it but cost too much: they go second.
 */
export function pickUsed<T extends { moves: string }>(
  set: ScoreSet,
  star: T,
  options: readonly T[],
  used: Used,
): { lead: T; next: T[] } {
  const seen = new Set([turnsId(star.moves)]);
  const earned: { option: T; solvers: number }[] = [];
  for (const option of options) {
    const solvers = used.least(option.moves);
    const id = turnsId(option.moves);
    if (
      seen.has(id) ||
      solvers < MIN_SOLVERS ||
      solvers < TIMES_STAR * used.most(star.moves)
    )
      continue;
    seen.add(id);
    earned.push({ option, solvers });
  }
  earned.sort((a, b) => b.solvers - a.solvers);
  const cost = anyAngle(set, star.moves);
  const unused = !used.most(star.moves);
  const slow = ({ option, solvers }: (typeof earned)[number]) =>
    anyAngle(set, option.moves) >
    cost *
      (1 + (unused && solvers >= SURE_SOLVERS ? SURE_MARGIN : USED_MARGIN));
  const lead = earned.find((e) => !slow(e))?.option ?? star;
  return { lead, next: earned.filter(slow).map(({ option }) => option) };
}
