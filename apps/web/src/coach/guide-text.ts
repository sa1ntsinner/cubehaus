import {
  type CubeState,
  cubeState,
  detectSteps,
  type Face,
  parseReconstruction,
} from "@cubehaus/cube";
import type { Slot } from "@cubehaus/cube/pieces";

/**
 * A solve entered by confirming (DESIGN.md section 8d) is its reconstruction and nothing
 * else: a line a step, named as the editor names it. What is done, what comes next and the
 * step back are read from that text, so a solve left half way is found where it was left,
 * on any device, and the editor can go on with it.
 */

/** The steps of the strip: the cross, four pairs, OLL, PLL. Past them the cube is solved. */
export const STEPS = ["cross", 1, 2, 3, 4, "oll", "pll"] as const;
export const SOLVED = STEPS.length;

export type Progress = {
  /** The step that comes next, an index into `STEPS`. */
  at: number;
  /** The moves so far, a rotation a move. */
  moves: string[];
  /** The moves up to the end of the cross, once there is one. */
  cross: string[] | null;
  /** The cube is solved, by whatever steps. */
  solved: boolean;
  /** The last line carries the name its moves earn, even on a partial solve. */
  namedStep: boolean;
  /** Moves without a comment, as when the first look leaves OLL unfinished. */
  bareMoves: boolean;
  /** The final line solves the cube and carries the name written by withStep. */
  finishedStep: boolean;
};

const ORDINALS = ["1st pair", "2nd pair", "3rd pair", "4th pair"];

/** Where a text stands on its solve; null where a token in it is no move. */
export function progressOf(scramble: string, text: string): Progress | null {
  const recon = parseReconstruction(text, 3);
  if (recon.tokens.some((token) => token.kind === "invalid")) return null;
  const moves = recon.steps.map((step) => step.move);
  let at = 0;
  let cross: string[] | null = null;
  const steps = detectSteps(recon, scramble, "cfop");
  for (const [index, step] of steps.entries())
    for (const name of step?.split(" + ") ?? []) {
      const taken = /^(x*)cross$/.exec(name);
      if (taken) {
        at = 1 + (taken[1]?.length ?? 0);
        cross = moves.slice(0, recon.lines[index]?.to);
      } else if (ORDINALS.includes(name)) at = 2 + ORDINALS.indexOf(name);
      else if (name === "OLL") at = 6;
      else if (name === "PLL" || name === "LL" || name === "AUF") at = SOLVED;
    }
  const solved = isWhole(cubeState(3, [scramble, ...moves].join(" ")));
  // The last turn of the top is made with the last algorithm, not left for later.
  if (at === SOLVED && !solved) at = 6;
  const last = steps.at(-1);
  const line = recon.lines.at(-1);
  const namedStep = !!last && line?.comment === last;
  const bareMoves = line?.comment === null && line.to > line.from;
  const finishedStep = solved && namedStep;
  return { at, moves, cross, solved, namedStep, bareMoves, finishedStep };
}

/** Later than this no cross was being made: a method the strip has no steps for. */
const LATEST_CROSS = 16;

/** The solve is still to be entered, from its first step or from where it was left. */
export function toEnter(progress: Progress | null): Progress | null {
  if (!progress || progress.solved) return null;
  return progress.cross || progress.moves.length <= LATEST_CROSS
    ? progress
    : null;
}

const isWhole = (cube: CubeState) =>
  Object.values(cube).every((face) => face.every((c) => c === face[4]));

/** The text with one step more, on a line of its own under the name of what it did. */
export function withStep(scramble: string, text: string, moves: string) {
  const next = text ? `${text}\n${moves}` : moves;
  const name = detectSteps(parseReconstruction(next, 3), scramble, "cfop").at(
    -1,
  );
  return name ? `${next} // ${name}` : next;
}

/** One step back. */
export const withoutLast = (text: string) =>
  text.slice(0, Math.max(0, text.lastIndexOf("\n")));

/** Back to a step of the strip: every line after it began goes. */
export function backTo(scramble: string, text: string, step: number) {
  let left = text;
  while (left !== "" && (progressOf(scramble, left)?.at ?? 0) > step)
    left = withoutLast(left);
  // A line of rotations before the cross is no step anyone made.
  return step === 0 ? "" : left;
}

const DOWN: Record<Face, string> = {
  D: "",
  U: "x2",
  F: "x'",
  B: "x",
  R: "z",
  L: "z'",
};

/** The two side colours of a slot's pair, as it is named with the cross at the bottom. */
export function pairColours(
  cube: CubeState,
  cross: Face,
  slot: Slot,
): [Face, Face] {
  const at = (Object.keys(cube) as Face[]).find((f) => cube[f][4] === cross);
  const held = at && DOWN[at] ? cubeState(3, DOWN[at], cube) : cube;
  return [...slot].map((side) => held[side as Face][4]) as [Face, Face];
}

/** Every way to take the cube in hand from white on top, the shortest turn first. */
const GRIPS = ["", "x", "x2", "x'", "z", "z2", "z'"]
  .flatMap((tilt) =>
    ["", "y", "y2", "y'"].map((spin) => [tilt, spin].filter(Boolean)),
  )
  .sort((a, b) => a.length - b.length)
  .map((turns) => turns.join(" "));

/**
 * A first line as the person writes it. The scramble is read with white on top; someone
 * who holds the cube another way seldom says so, so moves that make no cross as written
 * are read from their own holding, and that turn is written before them.
 */
export function fromHolding(scramble: string, moves: string, holding: string) {
  if (progressOf(scramble, moves)?.at !== 0) return moves;
  const grip = GRIPS.find((turn) => {
    const cube = cubeState(3, turn);
    return cube.U[4] === holding[0] && cube.F[4] === holding[1];
  });
  const held = grip ? `${grip} ${moves}` : moves;
  return progressOf(scramble, held)?.at ? held : moves;
}
