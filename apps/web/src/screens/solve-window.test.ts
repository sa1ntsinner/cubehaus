import { expect, test } from "vitest";
import { keptComment } from "./SolveWindow";

test("a comment is kept as written: its lines stay lines, only the empty room round it goes", () => {
  expect(keptComment("lost the cross\ngood last layer")).toBe(
    "lost the cross\ngood last layer",
  );
  // Shift+Enter three times is three lines, and a blank one between stays.
  expect(keptComment("one\n\ntwo\r\nthree")).toBe("one\n\ntwo\nthree");
  expect(keptComment("  padded  \n  second \n\n")).toBe("padded\n  second");
  expect(keptComment("\n\n")).toBe("");
  // Moves written on one line are untouched, apostrophes and all.
  const moves = "z2 F' L D R' D2 U L' U L R' U R U2 L U L'";
  expect(keptComment(moves)).toBe(moves);
});
