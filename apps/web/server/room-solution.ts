import { cubeState } from "@cubehaus/cube";

// The server already knows the scramble. Accept a flat, bounded stream of
// single face turns only. A replay proves consistency, not hardware identity.
const turn = (value: unknown) =>
  typeof value === "string" &&
  value.length <= 3 &&
  /^[URFDLB]2?'?$/.test(value);
function solved(alg: string) {
  return Object.entries(cubeState(3, alg)).every(([side, stickers]) =>
    stickers.every((sticker) => sticker === side),
  );
}
export function validateSolution(
  scramble: string,
  moves: readonly string[],
): boolean {
  if (
    typeof scramble !== "string" ||
    scramble.length > 512 ||
    !Array.isArray(moves) ||
    moves.length < 2 ||
    moves.length > 1000
  )
    return false;
  for (const move of moves) if (!turn(move)) return false;
  if (!scramble.trim().split(/\s+/).every(turn) || solved(scramble))
    return false;
  return solved(`${scramble} ${moves.join(" ")}`);
}
