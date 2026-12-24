import type { cubeState, Face } from "@cubehaus/cube";
import { pieceMask } from "@cubehaus/cube/pieces";

/**
 * The stickers a picture says nothing of (DESIGN.md section 14c, *Grey says nothing*):
 * grey on the moving cube as they are on the flat pictures, never a darker shade of
 * their own colour, which reads as another colour.
 */
export type Unsaid =
  /** Only these pieces speak (`DFR`, `FR`), and the centres of the sides. */
  | { pieces: readonly string[] }
  /** These pieces speak by the top's own colour alone; every other piece whole. */
  | { topOnly: readonly string[] };

const ORDER = ["U", "L", "F", "R", "B", "D"] as const;

/** Which of a 3×3's 54 stickers, in the order of `ORDER`, are grey. */
export function unsaidMask(
  state: ReturnType<typeof cubeState>,
  unsaid: Unsaid,
): boolean[] {
  const letters: Face[] = ORDER.flatMap((face) => state[face]);
  if ("pieces" in unsaid) {
    const speaks = pieceMask(state, unsaid.pieces);
    return letters.map((_, i) => i % 9 !== 4 && !speaks[i]);
  }
  const half = pieceMask(state, unsaid.topOnly);
  return letters.map(
    (letter, i) => i % 9 !== 4 && Boolean(half[i]) && letter !== "U",
  );
}
