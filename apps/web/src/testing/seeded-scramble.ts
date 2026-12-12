import type { EventId } from "@cubehaus/core";

/**
 * Test builds only (`test-seed=N`): made-up scrambles in the generator's own notation, the
 * same for the same seed, so a spec can walk hundreds of them through the scramble's
 * layout quickly. They are random moves, not random states; only their lengths and
 * shapes matter here: the widest tokens each puzzle writes (`3Rw'`, `R++`) at its usual
 * count. Puzzles not listed come from the real generator.
 */
const cubes: Partial<Record<EventId, { size: number; length: number }>> = {
  "222": { size: 2, length: 11 },
  "333": { size: 3, length: 21 },
  "333oh": { size: 3, length: 21 },
  "333bf": { size: 3, length: 21 },
  "333fm": { size: 3, length: 21 },
  "444": { size: 4, length: 46 },
  "444bf": { size: 4, length: 46 },
  "555": { size: 5, length: 60 },
  "555bf": { size: 5, length: 60 },
  "666": { size: 6, length: 80 },
  "777": { size: 7, length: 100 },
};

/** A small fixed-seed generator (mulberry32), numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededScramble(
  event: EventId,
  random: () => number,
): string | null {
  const pick = <T>(items: readonly T[]) =>
    items[Math.floor(random() * items.length)] as T;
  if (event === "minx") {
    const lines: string[] = [];
    for (let line = 0; line < 7; line++) {
      const moves: string[] = [];
      for (let index = 0; index < 10; index++)
        moves.push(`${index % 2 ? "D" : "R"}${pick(["++", "--"])}`);
      moves.push(pick(["U", "U'"]));
      lines.push(moves.join(" "));
    }
    return lines.join("\n");
  }
  const cube = cubes[event];
  if (!cube) return null;
  const faces = ["U", "D", "R", "L", "F", "B"];
  const depth = Math.floor(cube.size / 2);
  const moves: string[] = [];
  let axis = -1;
  while (moves.length < cube.length) {
    const face = Math.floor(random() * faces.length);
    if (Math.floor(face / 2) === axis) continue;
    axis = Math.floor(face / 2);
    // How deep the turn goes: an outer face, else a wide turn of 2 to `depth` layers.
    const layers = cube.size <= 3 ? 1 : 1 + Math.floor(random() * depth);
    const prefix = layers > 2 ? String(layers) : "";
    const wide = layers > 1 ? "w" : "";
    moves.push(`${prefix}${faces[face]}${wide}${pick(["", "'", "2"])}`);
  }
  return moves.join(" ");
}
