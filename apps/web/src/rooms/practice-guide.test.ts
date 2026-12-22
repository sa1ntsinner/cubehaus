import { expect, test } from "vitest";
import { scrambleGuide } from "./practice-guide";

const guide = scrambleGuide("R2 U F' L D2");

test("each turn of the scramble moves the place on, a half turn in two", () => {
  expect(guide.count).toBe(5);
  expect(guide.read("")).toEqual({ at: 0 });
  expect(guide.read("R")).toEqual({ at: 0 });
  expect(guide.read("R'")).toEqual({ at: 0 });
  expect(guide.read("R R")).toEqual({ at: 1 });
  expect(guide.read("R R U F'")).toEqual({ at: 3 });
  expect(guide.read("R R U F' L D D")).toEqual({ at: 5 });
});

test("a wrong turn is undone by name, the last one first", () => {
  expect(guide.read("R R U F")).toEqual({ at: 2, undo: "F'" });
  expect(guide.read("R R U U")).toEqual({ at: 2, undo: "U'" });
  expect(guide.read("R R U B B")).toEqual({ at: 2, undo: "B2" });
  expect(guide.read("R R U B L'")).toEqual({ at: 2, undo: "L" });
  expect(guide.read("R R U B L' L")).toEqual({ at: 2, undo: "B'" });
  expect(guide.read("R R U B L' L B'")).toEqual({ at: 2 });
});

test("opposite faces made in either order are the same place", () => {
  const pair = scrambleGuide("R L U");
  expect(pair.read("L")).toEqual({ at: 0, undo: "L'" });
  expect(pair.read("L R")).toEqual({ at: 2 });
  expect(pair.read("R L R' L'")).toEqual({ at: 0 });
});

test("only the turns after the last right one are undone", () => {
  const back = scrambleGuide("F2 R' U");
  expect(back.read("F F R'")).toEqual({ at: 2 });
  expect(back.read("F F R' R'")).toEqual({ at: 2, undo: "R" });
  expect(scrambleGuide("R U").read("R R R")).toEqual({ at: 1, undo: "R2" });
  const three = scrambleGuide("F R2 U");
  expect(three.read("F R R B L L")).toEqual({ at: 2, undo: "L2" });
  expect(three.read("F R R B")).toEqual({ at: 2, undo: "B'" });
});

test("a half turn may come as one, either way round", () => {
  const half = scrambleGuide("R2 U");
  expect(half.read("R2'")).toEqual({ at: 1 });
  expect(half.read("R2 B2'")).toEqual({ at: 1, undo: "B2" });
  expect(half.read("R' R'")).toEqual({ at: 1 });
});
