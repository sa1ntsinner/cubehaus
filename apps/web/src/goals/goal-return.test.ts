import { expect, test } from "vitest";
import { goalAfter } from "./goal-return";

const pll = { id: "g1", trainer: "#/trainers/pll/" };

test("the goal is kept while its trainer is in view, its own ways included", () => {
  expect(goalAfter(pll, "#/trainers/pll/practice/cube")).toBe(pll);
  expect(goalAfter(pll, "#/trainers/pll/practice/recognise")).toBe(pll);
  expect(goalAfter(pll, "#/trainers/pll/guide")).toBe(pll);
});

test("any other screen forgets it: the timer, Today, another trainer", () => {
  expect(goalAfter(pll, "#/")).toBeNull();
  expect(goalAfter(pll, "#/today")).toBeNull();
  expect(goalAfter(pll, "#/trainers/oll/practice/cube")).toBeNull();
  expect(goalAfter(null, "#/trainers/pll/practice/cube")).toBeNull();
});
