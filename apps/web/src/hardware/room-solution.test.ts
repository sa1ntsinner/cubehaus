import { cube3x3x3 } from "cubing/puzzles";
import { expect, test } from "vitest";
import { validateSolution } from "../../server/room-solution";
import { cubeAttempt } from "./smart-cube";

test("the server replays turns against the current scramble", () => {
  const moves = ["D", "F2", "R'"];
  expect(validateSolution("R F2 D'", moves)).toBe(true);
  expect(validateSolution("R F2 D", moves)).toBe(false);
  expect(validateSolution("R F2 D'", ["D", "U", "U'", "F2", "R'"])).toBe(true);
  expect(validateSolution("R R'", ["R", "R'"])).toBe(false);
});
test("no ignored tokens, malformed arrays or pathological input", () => {
  for (const bad of [
    [],
    ["U' R'"],
    ["U'", "x", "R'"],
    ["U'", "R'", null],
    ["U'", 42, "R'"],
    ["U'", ...Array(1000).fill("R"), "R'"],
    "U' R'",
    null,
  ]) {
    expect(validateSolution("R U", bad as string[])).toBe(false);
  }
  expect(validateSolution("R malformed U", ["U'", "R'"])).toBe(false);
});
test("the device and server agree on an actual 3×3 move sequence", async () => {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const setup = "F2 D B' L2 U R U2 B2 F D2 L D' R F2 U2 L B";
  const run = cubeAttempt(solved, setup);
  const tokens = setup.split(" ");
  for (const [i, t] of tokens.entries()) run.move(t, i * 100);
  expect(run.read().phase).toBe("ready");
  for (const [i, t] of tokens.reverse().entries()) {
    const undo = t.endsWith("'") ? t[0] : t.endsWith("2") ? t : `${t}'`;
    run.move(undo ?? "", 3000 + i * 100);
  }
  const result = run.read();
  if (result.phase !== "done") throw Error("incomplete replay");
  expect(validateSolution(setup, result.moves)).toBe(true);
  expect(result.ms).toBe(1600);
});
