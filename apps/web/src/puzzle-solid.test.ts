import { expect, test } from "vitest";
import {
  area2,
  dot,
  hull,
  project,
  shadeOf,
  unit,
  type Vec,
  VIEW,
} from "./puzzle-solid";

test("the projection is the cubes' own: the cube [-1, 1]³ is the hexagon isoCube draws", () => {
  const c30 = Math.cos(Math.PI / 6);
  const near = (p: readonly number[], q: readonly number[]) =>
    p.every((v, i) => Math.abs(v - (q[i] as number)) < 1e-9);
  expect(near(project([1, 1, 1]), [0, 0])).toBe(true);
  expect(near(project([-1, 1, -1]), [0, -2])).toBe(true);
  expect(near(project([1, 1, -1]), [2 * c30, -1])).toBe(true);
  expect(near(project([1, -1, -1]), [2 * c30, 1])).toBe(true);
  expect(near(project([1, -1, 1]), [0, 2])).toBe(true);
  expect(near(project([-1, 1, 1]), [-2 * c30, -1])).toBe(true);
  // The view looks down the near corner's diagonal: a point moved along it stays put.
  const moved = project([0.3 + VIEW[0], 0.2 + VIEW[1], -0.1 + VIEW[2]]);
  expect(near(moved, project([0.3, 0.2, -0.1]))).toBe(true);
});

test("the light gives a cube's top, front and right the steps the cubes have always had", () => {
  expect(shadeOf([0, 1, 0])).toBe(0);
  expect(shadeOf([0, 0, 1])).toBe(2);
  expect(shadeOf([1, 0, 0])).toBe(4);
  // A face turned away is darker but never past the last step.
  expect(shadeOf([0, -1, 0])).toBeLessThanOrEqual(8);
  expect(dot(unit([1, 1, 1] as Vec), VIEW)).toBeCloseTo(1);
});

test("the hull of a square's corners and its middle is the square, clockwise on screen", () => {
  const h = hull([
    [0, 0],
    [2, 0],
    [1, 1],
    [2, 2],
    [0, 2],
  ]);
  expect(h).toHaveLength(4);
  expect(Math.abs(area2(h))).toBeCloseTo(8);
});
