import { type CubeState, cubeState } from "@cubehaus/cube";
import { takenBack, tidy } from "@cubehaus/cube/turns";
import { expect, test } from "vitest";
import { randomSetup } from "./random-setup";

/**
 * A person's own algorithm may end with the cube held another way (`x R2 F R ...` and no
 * `x'` after it), so the moves that make its case begin on a side. The scramble leaves the
 * case all the same, with nothing but the last layer to solve.
 */
const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
};
const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);
const whole = (cells: readonly string[]) =>
  cells.every((cell) => cell === cells[0]);
/** Held again as before the algorithm: by the centres, which the 2×2 lends from a 3×3. */
const upright = (scramble: string, alg: string, n: 2 | 3): CubeState => {
  const hold = HOLDS.find((one) => {
    const { U, F } = cubeState(3, `${alg} ${one}`);
    return U[4] === "U" && F[4] === "F";
  });
  if (hold === undefined) throw new Error(`${alg} ends between two holds`);
  return cubeState(n, `${scramble} ${alg} ${hold}`);
};
const lower = (cube: CubeState, n: number) =>
  whole(cube.D) &&
  (["F", "R", "B", "L"] as const).every((side) => whole(cube[side].slice(n)));
const solved = (cube: CubeState, n: number) =>
  ["", "U", "U2", "U'"].some((turn) =>
    Object.values(cubeState(n, turn, cube)).every(whole),
  );

const OWN: [string, string, 2 | 3][] = [
  ["pll", "x R2 F R F' R U2 r' U r U2", 3],
  ["pll", "x R' U R' D2 R U' R' D2 R2", 3],
  ["oh-pll", "x R' U R' D2 R U' R' D2 R2", 3],
  ["oll", "x R' U R D' R' U' R D", 3],
  ["coll", "x R' U R D' R' U' R D", 3],
  ["two-anti", "x R2 U2 R2", 2],
];
test.each(OWN)("%s: %s", async (set, alg, n) => {
  const rng = seeded(7);
  for (let i = 0; i < 24; i++) {
    const scramble = await randomSetup(
      { set, moves: takenBack(alg.split(" ")).join(" "), algs: [alg] },
      rng,
    );
    const cube = upright(scramble, alg, n);
    if (n === 3) expect(lower(cube, 3), scramble).toBe(true);
    if (set === "oll" || set === "coll")
      expect(whole(cube.U), scramble).toBe(true);
    else expect(solved(cube, n), scramble).toBe(true);
    expect(tidy(scramble.split(" ")), scramble).toBe(true);
  }
});

test("a case with every piece fixed has many scrambles, one refused or not", async () => {
  const e = "R L F2 R' L' U B2 U2 L2 U F2 U' L2 U2 B2 U R2";
  const rng = seeded(8);
  const met = new Set<string>();
  for (let i = 0; i < 40; i++)
    met.add(
      await randomSetup(
        { set: "pll", moves: takenBack(e.split(" ")).join(" "), algs: [e] },
        rng,
      ),
    );
  expect(met.size).toBeGreaterThan(36);
}, 30_000);
