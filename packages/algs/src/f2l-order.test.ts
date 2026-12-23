import {
  f2lKey,
  f2lOf,
  f2lSolved,
  placePair,
  slotPattern,
  unslotPattern,
} from "@cubehaus/scramble/f2l";
import { f2lState } from "@cubehaus/scramble/f2l-state";
import { describe, expect, it } from "vitest";
import { f2lOrder } from "./f2l-order";
import { trainerSet } from "./index";
import { kpuzzle } from "./verify";

const SLOTS = ["f2l", "f2l-left", "f2l-back", "f2l-back-left"] as const;

/** The case ids as shipped before the order existed: they are stored progress. */
const IDS = [
  "f2l-0000",
  "f2l-0001",
  "f2l-0010",
  "f2l-0011",
  "f2l-0020",
  "f2l-0021",
  "f2l-0030",
  "f2l-0031",
  "f2l-0100",
  "f2l-0101",
  "f2l-0110",
  "f2l-0111",
  "f2l-0120",
  "f2l-0121",
  "f2l-0130",
  "f2l-0131",
  "f2l-0200",
  "f2l-0201",
  "f2l-0210",
  "f2l-0211",
  "f2l-0220",
  "f2l-0221",
  "f2l-0230",
  "f2l-0231",
  "f2l-0080",
  "f2l-0081",
  "f2l-0180",
  "f2l-0181",
  "f2l-0280",
  "f2l-0281",
  "f2l-4000",
  "f2l-4001",
  "f2l-4100",
  "f2l-4101",
  "f2l-4200",
  "f2l-4201",
  "f2l-4081",
  "f2l-4180",
  "f2l-4181",
  "f2l-4280",
  "f2l-4281",
];

/**
 * An algorithm for each number, 1 to 41, as two public lists give them (they agree on
 * every one): the numbers cubers use.
 */
const NUMBERED = `
U R U' R' | F R' F' R | F' U' F | R U R'
U' R U R' U2 R U' R' | U' r U' R' U R U r' | U' R U2 R' U' R U2 R' | y' R' U2 R U R' U2 R y
U' R U' R' U F' U' F | U' R U R' U R U R' | U' R U2 R' U F' U' F | R U' R' U R U' R' U2 R U' R'
y' U R' U R U' R' U' R y | U' R U' R' U R U R' | R U R' U2 R U' R' U R U' R' | R U' R' U2 F' U' F
R U2 R' U' R U R' | y' R' U2 R U R' U' R y | U R U2 R' U R U' R' | U' R U' R2 F R F' R U' R'
U R U R' U R U' R' | r U' r' U2 r U r' | U R U' R' U' R U' R' U R U' R' | U' R U R2 F R F' R U' R'
U' R' F R F' R U R' | U R U' R' F R' F' R | R U' R' U R U' R' | R U R' U' F R' F' R
R' F R F' U R U' R' | R U R' U' R U R' | U' R' F R F' R U' R' | U R U' R' U R U' R' U R U' R'
U' R U' R' U2 R U' R' | U R U R' U2 R U R' | U' R U R' U F' U' F | U F' U' F U' R U R'
R2 U2 F R2 F' U2 R' U R' | R U' R' U' R U R' U2 R U' R' | R U' R' U R U2 R' U R U' R'
r U' r' U2 r U r' R U R' | R U' R' r U' r' U2 r U r'
`
  .split(/[|\n]/)
  .map((alg) => alg.trim())
  .filter(Boolean);

describe("F2L under the numbers cubers use", () => {
  it("leaves every shipped id as it was", () => {
    expect(trainerSet("f2l").map((c) => c.id)).toEqual(IDS);
    for (const set of SLOTS.slice(1))
      expect(
        trainerSet(set).map((c) => c.id.replace(`${set}-`, "f2l-")),
      ).toEqual(IDS);
  });

  it("gives each case the number its algorithm has in the public lists", async () => {
    const solved = (await kpuzzle()).defaultPattern();
    const order = f2lOrder("f2l");
    expect(NUMBERED.length).toBe(41);
    for (const [i, alg] of NUMBERED.entries()) {
      const place = order[i] as (typeof order)[number];
      expect(place.label).toBe(`F2L ${i + 1}`);
      const case_ = slotPattern(
        placePair(solved, f2lState(place.id.slice(4))),
        "fr",
      );
      // The turn of the top the list writes first is any of the four.
      const solves = ["", "U", "U'", "U2"].some((auf) =>
        f2lSolved(case_.applyAlg(`${auf} ${alg}`.trim())),
      );
      expect(solves, `${place.label} ${alg}`).toBe(true);
    }
    for (const set of SLOTS)
      expect(
        f2lOrder(set)
          .map((o) => o.id)
          .sort(),
      ).toEqual(
        trainerSet(set)
          .map((c) => c.id)
          .sort(),
      );
  });

  it("has the same number in the stored data as on the screen, in every slot", () => {
    for (const set of SLOTS) {
      const shown = new Map(f2lOrder(set).map((c) => [c.id, c.label]));
      for (const c of trainerSet(set))
        expect(c.label, c.id).toBe(shown.get(c.id));
    }
    // `U2 r U' R' U R U r'` solves it: F2L 6 wherever it is written.
    expect(trainerSet("f2l").find((c) => c.id === "f2l-0131")?.label).toBe(
      "F2L 6",
    );
  });

  it("matches all 41 rows by whole-cube rotations, never reflections, and solves from each start", async () => {
    const puzzle = await kpuzzle();
    const reference = f2lOrder("f2l");
    for (const [set, slot, turns] of [
      ["f2l", "fr", 0],
      ["f2l-left", "fl", 3],
      ["f2l-back", "br", 1],
      ["f2l-back-left", "bl", 2],
    ] as const) {
      const cases = new Map(trainerSet(set).map((c) => [c.id, c]));
      for (const [i, entry] of f2lOrder(set).entries()) {
        const c = cases.get(entry.id);
        if (!c) throw Error(entry.id);
        const cube = slotPattern(
          placePair(puzzle.defaultPattern(), f2lState(c.state)),
          slot,
        );
        let rotated = cube;
        for (let n = 0; n < turns; n++) rotated = unslotPattern(rotated, "br");
        expect(f2lKey(f2lOf(rotated)), entry.id).toBe(
          reference[i]?.id.slice(4),
        );
        for (const alg of c.algs) {
          const auf = ["", "U", "U2", "U'"][alg.auf];
          const solved = cube.applyAlg(
            [auf, alg.moves].filter(Boolean).join(" "),
          );
          expect(f2lSolved(solved), `${entry.id} ${alg.moves}`).toBe(true);
        }
      }
    }
  });
});
