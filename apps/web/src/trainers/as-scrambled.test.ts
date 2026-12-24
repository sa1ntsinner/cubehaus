import { cubeState } from "@cubehaus/cube";
import { expect, test } from "vitest";
import { plainMoves } from "../learn/algs";
import { startIn } from "../screens/AlgChoice";
import { loadPlainSet } from "../screens/grouped-sets";
import type { TrainSet } from "../train-state";
import { laidAt } from "./as-scrambled";
import { leadFor } from "./drill-resume";
import { inverse } from "./f2l-base";

const alike = (faces: readonly string[]) => new Set(faces).size === 1;

test("after a scramble the answer has the first turn this very cube needs", async () => {
  for (const set of ["f2l", "f2l-back-left", "oll", "pll"] as const) {
    for (const c of await loadPlainSet(set as TrainSet)) {
      const alg = c.algs[0];
      if (!alg) continue;
      const start = startIn(set as TrainSet, alg);
      for (const turn of ["", "U", "U2", "U'"]) {
        // Any cube the case stands on, turned any way at the end.
        const scramble = [inverse(start.moves), turn].join(" ").trim();
        const lay = laidAt(set as TrainSet, scramble, start);
        expect(lay, `${set} ${c.label} ${turn}`).not.toBeNull();
        const written = `${leadFor(start, lay ?? 0)} ${start.moves}`.trim();
        const told = set.startsWith("f2l") ? plainMoves(written) : written;
        const after = cubeState(3, `${scramble} ${told}`);
        expect(alike(after.D) && alike(after.F.slice(3))).toBe(true);
        if (!set.startsWith("f2l")) expect(alike(after.U)).toBe(true);
        if (set.startsWith("f2l")) expect(told).not.toMatch(/[xyzd]/);
      }
    }
  }
});

test("a set whose algorithms are not told here has no such turn", () => {
  expect(
    laidAt("coll", "R U R'", { turns: 0, rotation: 0, moves: "R", dropped: 0 }),
  ).toBeNull();
});
