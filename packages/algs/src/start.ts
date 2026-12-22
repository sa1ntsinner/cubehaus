/**
 * Where an algorithm starts (DESIGN.md section 14a, 2026-12-15): the case is drawn as the
 * cube stands when the person's algorithm begins, so the picture shows where the bar or
 * the headlights must be. A turn of the top before the algorithm (its `auf`, and any `U`,
 * `U'` or `U2` it is written with at its head) and a turn of the whole cube about the
 * vertical (`y`, `y'`, `y2`) at its head are folded into the picture and left out of the
 * moves written and counted. A closing turn stays written. The stored algorithm keeps its
 * setup turn: the fold is made where it is shown. One implementation for every screen,
 * PLL prediction's (apps/web trainers/prediction.ts) among them.
 */

/** How a set's picture can take a `y` at an algorithm's head. */
export type YFold =
  /** A picture of the top and the top row of each side: a `y` looks as a `U` does. */
  | "as-u"
  /** The 2×2's pictures: the whole cube turns, its bottom layer with it. */
  | "whole"
  /** A picture tied to a slot or a face in front (F2L, the last slot, Roux's second block, the big cubes' centres): a `y` stays written. */
  | "none";

export type Start = {
  /** U turns of the picture before the moves shown, 0 to 3. */
  turns: number;
  /** Quarter turns `y` of the whole cube folded in as well (`whole` sets only), 0 to 3. */
  rotation: number;
  /** The moves the hands make from the picture. */
  moves: string;
  /** Turns of the top taken off the head of the moves, for the move count. */
  dropped: number;
};

const HEAD = /^([Uy])(2'?|'|)$/;
const quarters = (amount: string) => (amount === "'" ? 3 : amount ? 2 : 1);

/** The head of `moves` that the picture takes: the leading `U` and `y` turns. */
export function startOf(
  alg: { moves: string; auf?: number },
  y: YFold = "as-u",
): Start {
  const words = alg.moves.trim().split(/\s+/).filter(Boolean);
  let u = 0;
  let r = 0;
  let dropped = 0;
  let at = 0;
  for (; at < words.length; at++) {
    const head = HEAD.exec(words[at] as string);
    if (!head) break;
    const [, face, amount = ""] = head;
    if (face === "y" && y === "none") break;
    if (face === "U") {
      u += quarters(amount);
      dropped++;
    } else r += quarters(amount);
  }
  const plain = y === "as-u" ? r : 0;
  return {
    turns: ((alg.auf ?? 0) + u + plain) % 4,
    rotation: y === "whole" ? r % 4 : 0,
    moves: words.slice(at).join(" "),
    dropped,
  };
}

/** How the pictures of a set take a `y` at an algorithm's head. */
export function yFoldOf(set: string): YFold {
  if (set.startsWith("two-")) return "whole";
  if (/^(f2l|ls-|wv|vls|sb)/.test(set)) return "none";
  // The big cubes' centres are drawn with the front in view; their parity and edges
  // from above.
  if (/^(four|five)-l2c/.test(set)) return "none";
  return "as-u";
}

/** The U turn written before an algorithm, 0 to 3 quarter turns. */
export const U_TURN = ["", "U", "U2", "U'"] as const;
