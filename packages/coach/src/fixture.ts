import { inverseMove } from "@cubehaus/cube";

// Four distinct insertions, Sune, T perm, AUF. Deliberate backtracking
// in the cross and last layer, and a long gap before the second pair.
export function fullTrace() {
  const moves = [
    "R R' B B' F R' D' L2 F' D",
    "R' U' R",
    "L U L'",
    "L' U' L",
    "U R U' R'",
    "F F' B B' R U R' U R U2 R'",
    "R R' B B' R U R' U' R' F R2 U' R' U' R U R' F'",
    "U",
  ]
    .join(" ")
    .split(" ");
  const offsets = moves.map((_, i) => i * 100 + (i >= 13 ? 900 : 0));
  return {
    moves,
    scramble: moves.map(inverseMove).reverse().join(" "),
    offsets,
    ms: offsets.at(-1) as number,
  };
}

export function seededRandom(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}
