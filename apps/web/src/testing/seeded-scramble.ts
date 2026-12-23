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

/** The most moves (Square-1: turn pairs) seen in thousands of the generator's own. */
const longest: Partial<Record<EventId, number>> = {
  "444": 48,
  "444bf": 48,
  fto: 31,
  sq1: 16,
};
/** The two wide turns that set a blindfolded cube's orientation at the scramble's end. */
const orientation: Partial<Record<EventId, [string, string]>> = {
  "333bf": ["Rw", "Uw"],
  "444bf": ["x", "y"],
  "555bf": ["3Rw", "3Uw"],
};
const clockPins = [
  ["UR", "DR", "DL", "UL", "U", "R", "D", "L", "ALL"],
  ["U", "R", "D", "L", "ALL"],
];

/**
 * A scramble as long as the event's come (e2e/scramble-lines.spec.ts): a random-state
 * puzzle's length varies, and here every one has up to its longest. The generator itself
 * takes a quarter of a second for a 4×4, too long for thousands.
 */
export function longScramble(event: EventId, random: () => number): string {
  const pick = <T>(items: readonly T[]) =>
    items[Math.floor(random() * items.length)] as T;
  const moves: string[] = [];
  const most = longest[event];
  if (event === "clock") {
    const side = (pins: readonly string[]) =>
      pins.map((pin) => `${pin}${Math.floor(random() * 7)}${pick(["+", "-"])}`);
    return [
      ...side(clockPins[0] as string[]),
      "y2",
      ...side(clockPins[1] as string[]),
    ].join(" ");
  }
  if (event === "sq1" && most) {
    const turn = () => Math.floor(random() * 12) - 5;
    const pairs = Math.floor(random() * 6) + most - 5;
    while (moves.length < pairs) moves.push(`(${turn()},${turn()})`);
    return moves.join(" / ");
  }
  if (event === "fto" && most) {
    const faces = ["U", "D", "R", "L", "F", "B", "BL", "BR"];
    const count = Math.floor(random() * 4) + most - 3;
    let last = "";
    while (moves.length < count) {
      const face = pick(faces);
      if (face === last) continue;
      last = face;
      moves.push(`${face}${pick(["", "'"])}`);
    }
    return moves.join(" ");
  }
  const made = seededScramble(event, random);
  if (made === null) throw new Error(`No made-up scramble for ${event}`);
  moves.push(...made.split(" "));
  if (most) {
    const more = seededScramble(event, random)?.split(" ") ?? [];
    const count = Math.floor(random() * 4) + most - 3;
    moves.push(...more.slice(0, Math.max(0, count - moves.length)));
  }
  for (const turn of orientation[event] ?? [])
    moves.push(`${turn}${pick(["", "'", "2"])}`);
  return moves.join(" ");
}
