/**
 * The 4×4 and 5×5 sets at run time: which cube a set is for, how its cases are drawn, and
 * a picture after U turns. No cube model behind it: a case ships its picture (big.ts
 * reads it from our sticker model when the data is built).
 */
export type BigSetId =
  | "four-parity"
  | "four-l2c"
  | "four-l2e"
  | "five-l2c"
  | "five-l2e";

export const BIG_SETS: readonly BigSetId[] = [
  "four-parity",
  "four-l2c",
  "four-l2e",
  "five-l2c",
  "five-l2e",
];

/** The cube's size for a set or case id of a big cube, or null for any other. */
export const bigSize = (id: string): 4 | 5 | null =>
  id.startsWith("four-") ? 4 : id.startsWith("five-") ? 5 : null;

/**
 * How a big cube's case is drawn.
 *
 * - `top`: the top face with the top row of each side round it, as a last-layer case:
 *   `n * n` letters of U row by row from the back left, then the top rows of F, R, B and L
 *   as each is seen from outside (parity, the last two edges).
 * - `fold`: the top face over the front face, as the cube shows them tilted toward the
 *   eye: `n * n` letters of U, then `n * n` of F (the last two centres).
 *
 * `x` is a sticker that says nothing.
 */
export type BigShape = "top" | "fold";
export const bigShape = (id: string): BigShape =>
  /^(four|five)-l2c/.test(id) ? "fold" : "top";

/**
 * A big cube's picture after `turns` U turns of the cube: the top face turns a quarter
 * clockwise each time; round a `top` picture each side's row moves to the side on its
 * left as seen from above (F shows R's). A `fold` picture's front face shows centres
 * only, which a U turn leaves alone.
 */
export function turnBig(
  picture: string,
  n: number,
  shape: BigShape,
  turns: number,
): string {
  let p = picture;
  for (let k = ((turns % 4) + 4) % 4; k > 0; k--) {
    const u = p.slice(0, n * n);
    let turned = "";
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++)
        turned += u[(n - 1 - col) * n + row] as string;
    if (shape === "fold") p = turned + p.slice(n * n);
    else {
      const side = (i: number) => p.slice(n * n + i * n, n * n + (i + 1) * n);
      p = turned + side(1) + side(2) + side(3) + side(0);
    }
  }
  return p;
}
