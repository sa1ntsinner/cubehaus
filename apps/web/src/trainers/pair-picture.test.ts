import { loadBase, pairSets, ranked } from "@cubehaus/algs/base";
import { loadTrainerSet, pictureOf } from "@cubehaus/algs/trainer";
import { cubeState } from "@cubehaus/cube";
import type { Slot } from "@cubehaus/cube/pieces";
import { describe, expect, it } from "vitest";
import { inverse } from "./f2l-base";
import {
  cubieOf,
  PICTURE_PLACES,
  pairPicture,
  pairShown,
} from "./pair-picture";

const OPPOSITE: Record<string, string> = {
  U: "D",
  D: "U",
  F: "B",
  B: "F",
  R: "L",
  L: "R",
};

describe("a pair case's picture from its cube", () => {
  it("reads each visible sticker's cubie whole, whatever the turns", () => {
    const state = cubeState(3, "R U F' L2 D B' R2 U' F D2 L B");
    for (const place of PICTURE_PLACES) {
      const cubie = cubieOf(state, place);
      expect(new Set(cubie).size).toBe(cubie.length);
      for (const colour of cubie) expect(cubie).not.toContain(OPPOSITE[colour]);
    }
  });

  it("draws the numbered cases as Algorithms does, in every slot", async () => {
    for (const slot of ["FR", "FL", "BR", "BL"] as Slot[]) {
      const set = pairSets[slot];
      const base = await loadBase(set);
      const shipped = new Map(
        (await loadTrainerSet(set)).map((c) => [c.id, c] as const),
      );
      let compared = 0;
      for (const entry of base.cases) {
        const known = shipped.get(entry.id);
        const way = ranked(set, entry, "fast")[0];
        if (!known || !way) continue;
        expect(pairPicture(inverse(way.moves), slot)).toBe(pictureOf(known));
        compared++;
      }
      expect(compared).toBeGreaterThan(30);
    }
  });

  it("draws every pair position the base holds, those in other slots too", async () => {
    const base = await loadBase(pairSets.FR);
    for (const entry of base.cases) {
      const way =
        ranked(pairSets.FR, entry, "fast")[0] ??
        ranked(pairSets.FR, entry, "fast", ["FL", "BR", "BL"])[0];
      expect(way, entry.id).toBeDefined();
      // The pair is in sight in its colours: both pieces, a sticker of each at least.
      const setup = inverse(way?.moves ?? "");
      expect(pairPicture(setup, "FR").length).toBe(27);
      expect(pairShown(setup, "FR"), entry.id).toBeGreaterThanOrEqual(2);
    }
  });
});
