import { outerTurns, regrip } from "@cubehaus/coach/grip";
import { describe, expect, it } from "vitest";
import { practiceSet } from "./algorithms";
import { executed } from "./executed";

const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const OTHER = "R2 U R2 U' R2 U' D R2 U' R2 U R2 D'";
const cube = (moves: string, spin = "") =>
  regrip(outerTurns(moves.split(" ")), spin).flatMap((m) =>
    m.endsWith("2") ? [m[0] as string, m[0] as string] : [m],
  );
const slip = (at: number, ...extra: string[]) => {
  const list = T.split(" ");
  return cube([...list.slice(0, at), ...extra, ...list.slice(at)].join(" "));
};

describe("what was turned, against the case's algorithms", () => {
  it("knows an algorithm turned as it is written, from any front, the top before and after", () => {
    expect(executed(cube(T), [T, OTHER])).toEqual({
      alg: T,
      how: "clean",
      at: null,
    });
    expect(executed(cube(T, "y"), [T])).toMatchObject({ how: "clean" });
    expect(executed(["U", ...cube(T), "U'"], [T])).toMatchObject({
      how: "clean",
    });
    expect(executed(cube(OTHER), [T, OTHER])).toMatchObject({
      alg: OTHER,
      how: "clean",
    });
  });

  it("knows wide turns and slices by the turns the cube tells", () => {
    for (const alg of [
      "r U R' U' r' F R F'",
      "M2 U M2 U2 M2 U M2",
      "x R' U R' D2 R U' R' D2 R2 x'",
    ])
      expect(executed(cube(alg), [alg]), alg).toMatchObject({ how: "clean" });
  });

  it("says where a wrong turn was taken back", () => {
    expect(executed(slip(5, "F'", "F"), [T])).toEqual({
      alg: T,
      how: "corrected",
      at: 5,
    });
    expect(executed(slip(8, "D", "D'"), [T])).toEqual({
      alg: T,
      how: "corrected",
      at: 8,
    });
  });

  it("has nothing to say of another algorithm turned without a slip", () => {
    const list = T.split(" ");
    list[9] = "U";
    expect(executed(cube(list.join(" ")), [T]).how).toBe("unknown");
  });

  it("does not take a top turned to and fro before or after for a slip", () => {
    const own = T.split(" ");
    own[9] = "U";
    for (const [before, after] of [
      [["U", "U'"], []],
      [["U", "U", "U"], []],
      [
        ["U'", "U"],
        ["U", "U", "U'"],
      ],
    ] as const) {
      expect(executed([...before, ...cube(T), ...after], [T])).toMatchObject({
        how: "clean",
      });
      expect(
        executed([...before, ...cube(own.join(" ")), ...after], [T]).how,
      ).toBe("unknown");
    }
    // With the top turned first, a slip is still named where it was.
    expect(executed(["U", "U'", ...slip(5, "F'", "F")], [T])).toMatchObject({
      how: "corrected",
      at: 5,
    });
  });

  it("says where it left the algorithm when turns were taken back", () => {
    const list = T.split(" ");
    list[9] = "U";
    list.push("R", "R'");
    expect(executed(cube(list.join(" ")), [T])).toMatchObject({
      alg: T,
      how: "astray",
      at: 9,
    });
  });

  it("names nothing where no algorithm is near", () => {
    expect(executed(cube("L D L' D' F B"), [T])).toEqual({
      alg: null,
      how: "unknown",
      at: null,
    });
    expect(executed([], [T])).toMatchObject({ how: "unknown" });
  });

  it("takes every algorithm of the last layer and F2L for itself", async () => {
    for (const set of ["pll", "oll", "coll", "f2l"] as const)
      for (const c of await practiceSet(set, null))
        for (const { moves } of c.algs)
          expect(
            executed(cube(moves), [moves]),
            `${set} ${moves}`,
          ).toMatchObject({ how: "clean" });
  });
});
