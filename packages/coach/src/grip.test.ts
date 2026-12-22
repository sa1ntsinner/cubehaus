import { cubeState } from "@cubehaus/cube";
import { expect, it } from "vitest";
import { grip, join, rotateTo } from "./grip";

const solved = cubeState(3, "");
const spins = ["", "y", "y2", "y'"];
const tilts = ["", "x", "x2", "x'", "z", "z'"];

it("writes a turn of the whole cube in the fewest turns there are", () => {
  expect(rotateTo(solved, grip(cubeState(3, "x2 y2")))).toBe("z2");
  for (const tilt of tilts)
    for (const spin of spins) {
      const held = grip(cubeState(3, `${tilt} ${spin}`.trim()));
      const word = rotateTo(solved, held);
      expect(grip(cubeState(3, word))).toBe(held);
      expect(word.split(" ").length).toBeLessThanOrEqual(2);
      const one = ["x", "y", "z"].flatMap((r) => [r, `${r}2`, `${r}'`]);
      const single = one.some((turn) => grip(cubeState(3, turn)) === held);
      if (single) expect(word.split(" ")).toHaveLength(1);
    }
});

it("joins parts without a turn of the cube too many", () => {
  expect(join("x2 y2", "R U R'")).toBe("z2 R U R'");
  expect(join("y'", "y U R")).toBe("U R");
  expect(join("R", "y y' x", "", "x' U")).toBe("R U");
  expect(join("y'", "U y R")).toBe("y' U y R");
});
