import {
  type Start,
  startOf,
  type TrainerCaseData,
  U_TURN,
  yFoldOf,
} from "@cubehaus/algs/trainer";

const isTurn = (move: string | undefined) => /^[xyz]/.test(move ?? "");

/** A turn of the cube before the moves apart from them; two and more stay among them. */
export function algParts(moves: string): { held: string; body: string[] } {
  const body = moves.split(/\s+/).filter(Boolean);
  const apart = body.length > 1 && isTurn(body[0]) && !isTurn(body[1]);
  return { held: apart ? (body.shift() as string) : "", body };
}

type Alg = TrainerCaseData["algs"][number];
/** How the moves are written (learn/algs.ts `plainMoves`). */
export type Spell = (moves: string) => string;

/**
 * Where an algorithm starts on a set's picture (start.ts): the turn of the top before it
 * and a leading y are the picture's, not the hands'.
 */
export const startIn = (set: string, alg: { moves: string; auf: number }) =>
  startOf(alg, yFoldOf(set));

/** An algorithm as its line in the list writes it, from where the picture stands. */
export function lineOf(
  set: string,
  alg: Alg,
  from: Start | undefined,
  spell: Spell = (moves) => moves,
) {
  const own = startIn(set, alg);
  const asked = from ? (own.turns - from.turns + 4) % 4 : 0;
  // A 2×2 algorithm held another way than the picture: the y stays written.
  const turned = from ? (own.rotation - from.rotation + 4) % 4 : 0;
  const moves = spell(
    [["", "y", "y2", "y'"][turned], own.moves].filter(Boolean).join(" "),
  );
  const { held, body: written } = algParts(moves);
  // Written without turning the cube, the moves may begin with a turn of the top as well:
  // it is one turn with the one before them.
  const begins = held ? -1 : U_TURN.indexOf((written[0] ?? "") as "U");
  const before = begins > 0 ? (asked + begins) % 4 : asked;
  const first = [U_TURN[before] ?? "", held].filter(Boolean);
  const body = begins > 0 ? written.slice(1) : written;
  return {
    /** The turn of the top before the moves, in quarters. */
    before,
    /** The turn of the whole cube before them. */
    held,
    /** The hands' own moves, as they are written here. */
    count: body.filter((move) => !/^[xyz]/.test(move)).length,
    moves: [...first, ...body],
  };
}

/**
 * Written without turning the cube, algorithms that differ in the grip alone read letter
 * for letter alike: each line stands once, as the one in use where that is among them.
 * The person's own stay as they were typed.
 */
export function oneOfEachLine(
  set: string,
  algs: readonly Alg[],
  from: Start | undefined,
  spell: Spell,
  own: ReadonlySet<string>,
  inUse: Alg | undefined,
): readonly Alg[] {
  const at = new Map<string, number>();
  const kept: Alg[] = [];
  for (const alg of algs) {
    const line = lineOf(set, alg, from, own.has(alg.moves) ? undefined : spell);
    const key = line.moves.join(" ");
    const first = at.get(key);
    if (own.has(alg.moves) || first === undefined) {
      if (first === undefined) at.set(key, kept.length);
      kept.push(alg);
    } else if (alg === inUse) kept[first] = alg;
  }
  return kept;
}
