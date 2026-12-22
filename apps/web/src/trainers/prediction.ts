import { type CubeState, cubeState } from "@cubehaus/cube";

/**
 * PLL prediction (DESIGN.md section 14c): the last layer before the OLL, with its edges
 * oriented (the seven OCLL cases), and the question what the corners show once the
 * person's own OLL algorithm is done: all four sides with headlights (the corners
 * solved), one side, or none. Read from the sticker model, so the picture and the answer
 * come from the same cube. No React here.
 */
export type CornerAfter = "solved" | "lights" | "none";
export const CORNERS_AFTER: readonly CornerAfter[] = [
  "solved",
  "lights",
  "none",
];
export const isCornerAfter = (value: string): value is CornerAfter =>
  (CORNERS_AFTER as readonly string[]).includes(value);

/** A move written back to front: `R` is `R'`, `R'` is `R`, a half turn stays. */
function undo(move: string): string {
  if (/2'?$/.test(move)) return move.replace(/'$/, "");
  return move.endsWith("'") ? move.slice(0, -1) : `${move}'`;
}

/** The moves of an algorithm as the model reads them: no brackets, one per word. */
const movesOf = (alg: string) =>
  alg
    .replace(/[()[\]]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

export const inverse = (alg: string) =>
  movesOf(alg).reverse().map(undo).join(" ");

/** The 24 ways a cube can be held, as turns of the whole cube. */
const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((first) =>
  ["", "y", "y2", "y'"].map((then) => `${first} ${then}`.trim()),
);

/**
 * `alg` with the turn of the whole cube that holds it again by its centres, U on top and
 * F in front: an algorithm with wide or slice moves (`r`, `M`) carries the centres away,
 * and the person holds the cube by them before the next step.
 */
export function heldAlg(alg: string): string {
  const moves = movesOf(alg).join(" ");
  for (const hold of HOLDS) {
    const state = cubeState(3, `${moves} ${hold}`);
    if (state.U[4] === "U" && state.F[4] === "F")
      return `${moves} ${hold}`.trim();
  }
  throw new Error("No way to hold the cube");
}

/**
 * The last layer as `SideView` draws it: the top row by row from the back left, then the
 * front's top row and the right's, left to right as each side is seen.
 */
export const viewOfState = (state: CubeState) =>
  [...state.U, ...state.F.slice(0, 3), ...state.R.slice(0, 3)].join("");

/** What the corners of the top show round the four sides. */
export function cornersOf(state: CubeState): CornerAfter {
  const lights = (["F", "R", "B", "L"] as const).filter(
    (side) => state[side][0] === state[side][2],
  ).length;
  return lights === 4 ? "solved" : lights === 0 ? "none" : "lights";
}

export type PredictTask = {
  /** The last layer before the OLL, as `SideView` draws it. */
  view: string;
  /** What the corners show after the OLL algorithm. */
  answer: CornerAfter;
  /** The last layer after it, for the reveal. */
  after: string;
};

/**
 * A last layer that `oll` (the person's moves for the case) takes to `pll` (that case's
 * main moves) after `turns` U turns: the PLL undone, the top turned, the OLL undone. The
 * picture is drawn at the angle the algorithm starts from, so there is no AUF to guess.
 */
export function predictTask(
  oll: string,
  pll: string,
  turns: number,
): PredictTask {
  const top = ["", "U", "U2", "U'"][((turns % 4) + 4) % 4] as string;
  // A chosen writing can finish tilted. Restore its hold before reversing
  // it so the inverse starts on the last layer, even after an x or z.
  const afterAlg = `${inverse(heldAlg(pll))} ${top}`;
  const after = cubeState(3, afterAlg);
  const before = cubeState(3, `${afterAlg} ${inverse(heldAlg(oll))}`);
  return {
    view: viewOfState(before),
    answer: cornersOf(after),
    after: viewOfState(after),
  };
}
