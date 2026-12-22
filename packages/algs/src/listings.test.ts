import { cubeState } from "@cubehaus/cube";
import { findPiece, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import * as base from "./base";
import lists from "./candidates/list29.json";
import setups from "./candidates/list29-setups.json";
import { closeFrame } from "./family";
import { layerGoal } from "./layer-key";
import { executionKey } from "./merge-variants";
import { inverse } from "./pair-state";
import { setupOf } from "./trainer";

it("publishes the observed setups and original ranks at the verified angle", async () => {
  for (const set of [
    "pll",
    "oll",
    "coll",
    "cmll",
    "wv",
    "vls",
    "zbll",
  ] as const) {
    const db =
      set === "wv" || set === "vls" || set === "zbll"
        ? await base.loadLayer(set)
        : await base.loadBase(set);
    const overlap = set === "vls" ? "wv" : set === "zbll" ? "pll" : undefined;
    expect(
      db.cases.flatMap((c) => c.setups ?? []),
      set,
    ).toHaveLength(setups[set].length + (overlap ? setups[overlap].length : 0));
    const ranked = db.cases.flatMap((c) =>
      c.families.flatMap((f) => f.variants.filter((v) => v.sourceRank)),
    );
    const reference = [...lists[set], ...(overlap ? lists[overlap] : [])];
    expect(ranked, set).toHaveLength(
      new Set(reference.map(({ moves }) => executionKey(set, moves))).size,
    );
    for (const v of ranked) {
      expect(v.setupMoves, v.moves).toBeTruthy();
      const path = `${setupOf(set, v)} ${closeFrame(v.moves)}`;
      if (set === "wv" || set === "vls" || set === "zbll") {
        if (!layerGoal(set, path)) throw Error(path);
      } else {
        const result = cubeState(3, path);
        expect(slotsSolved(result), path).toHaveLength(4);
        expect(
          [0, 2, 6, 8].every((i) => result.U[i] === "U"),
          path,
        ).toBe(true);
        if (set !== "oll")
          for (const side of ["F", "R", "B", "L"] as const)
            expect(result[side][0], path).toEqual(result[side][2]);
      }
    }
  }
}, 30000);

it("keeps the second block distinct from cross-preserving pairs", async () => {
  const rows = await base.loadSecondBlock();
  expect(rows).toHaveLength(setups.sb.length);
  let count = 0;
  for (const row of rows) {
    expect(row.setups).toHaveLength(1);
    expect(row.preferred).toBe(row.families[0]?.variants[0]?.moves);
    for (const f of row.families)
      for (const v of f.variants) {
        const setup = setupOf("sb", v);
        const state = cubeState(3, setup);
        expect(base.pairFaces(state, "FR")).toBe(
          base.pairFaces(cubeState(3, inverse(v.moves)), "FR"),
        );
        const end = cubeState(3, `${setup} ${v.moves}`);
        expect(slotsSolved(end), v.moves).toHaveLength(4);
        for (const piece of ["DR", "DL"])
          expect(findPiece(end, piece).home).toBe(true);
        if (v.sourceRank) count++;
      }
  }
  expect(count).toBe(lists.sb.length);
});

it("corroborates second block with independent middle-slice insertions", async () => {
  const rows = await base.loadSecondBlock();
  expect(
    rows.some((c) =>
      c.families.some((f) => f.variants.some((v) => v.source === "list43")),
    ),
  ).toBe(true);
});
