import { expect, it } from "vitest";
import { readReconstruction } from "./index";

it("keeps labels on the solver's own intervals, independent of any scramble", () => {
  expect(
    readReconstruction(
      "x2 y’ // inspection\r\nR2 D' F // cross\n\n(U R U' R') // 1st pair\nL U // my setup\n// PLL skip",
    ),
  ).toEqual({
    moves: ["x2", "y'", "R2", "D'", "F", "U", "R", "U'", "R'", "L", "U"],
    labels: [
      { from: 0, to: 2, label: "inspection", step: "inspection" },
      { from: 2, to: 5, label: "cross", step: "cross" },
      { from: 5, to: 9, label: "1st pair", step: "1st pair" },
      { from: 9, to: 11, label: "my setup", step: null },
      { from: 11, to: 11, label: "PLL skip", step: null },
    ],
    invalid: [],
  });
});

it("expands parentheses, preserves rotations, slices and both wide spellings", () => {
  const result = readReconstruction(
    "x2 y'\n(r U Rw' U')2 M2 // OLL (9)\n z' D",
  );
  expect(result.moves.join(" ")).toBe("x2 y' r U Rw' U' r U Rw' U' M2 z' D");
  expect(result.labels).toEqual([
    { from: 2, to: 11, label: "OLL (9)", step: "OLL" },
  ]);
});

it("reports unparsed tokens without mislabelling following lines", () => {
  expect(readReconstruction("U\n? R // PLL").invalid).toEqual([
    { line: 2, text: "?" },
  ]);
  expect(readReconstruction("")).toEqual({
    moves: [],
    labels: [],
    invalid: [],
  });
});
