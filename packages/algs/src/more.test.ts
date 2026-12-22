import { cubeState } from "@cubehaus/cube";
import { expect, it } from "vitest";
import { topOf } from "./angles";
import { loadLayer } from "./base";
import { layerGoal } from "./layer-key";
import { loadTrainerSet } from "./load-set";
import {
  loadSecondBlockPairs,
  loadVls,
  loadZbll,
  loadZbllGroup,
  withWinterLists,
} from "./more-sets";
import { pictureOf } from "./pictures";
import { startOf, yFoldOf } from "./start";
import type { TrainerCaseData } from "./types";

/** Two rows that read the same are one algorithm. */
const rows = (set: string, c: TrainerCaseData) =>
  c.algs.map((alg) => JSON.stringify(startOf(alg, yFoldOf(set))));

const each = (
  set: "vls" | "zbll" | "sb" | "wv",
  cases: readonly TrainerCaseData[],
) => {
  for (const c of cases) {
    expect(c.algs.length, c.id).toBeGreaterThan(0);
    expect(new Set(rows(set, c)).size, c.id).toBe(c.algs.length);
    if (set === "sb") continue;
    for (const alg of c.algs) {
      const start = startOf(alg, yFoldOf(set));
      if (set === "wv" && !alg.setup) continue;
      expect(
        layerGoal(set, `${alg.setup} ${start.moves}`),
        `${c.id} ${alg.moves}`,
      ).toBe(true);
    }
  }
};

it("VLS: seven groups of 27, each setup and algorithm end with the layer up", async () => {
  const groups = await loadVls();
  expect(groups.map((g) => [g.id, g.cases.length])).toEqual(
    ["none", "ub", "ul", "ur", "ub-ul", "ub-ur", "ul-ur"].map((id) => [id, 27]),
  );
  each(
    "vls",
    groups.flatMap((g) => g.cases),
  );
});

it("ZBLL: seven shapes, listed without algorithms, each solved from its setup", async () => {
  const shapes = await loadZbll();
  expect(shapes.map((g) => [g.id, g.cases.length])).toEqual([
    ["t", 72],
    ["u", 72],
    ["l", 72],
    ["pi", 72],
    ["h", 40],
    ["s", 72],
    ["as", 72],
  ]);
  for (const shape of shapes) {
    expect(shape.cases.every((c) => c.algs.length === 0)).toBe(true);
    const cases = await loadZbllGroup(shape);
    each("zbll", cases);
    for (const c of cases)
      for (const alg of c.algs)
        expect(topOf(cubeState(3, alg.setup as string)), c.id).toBe(
          pictureOf(c, startOf(alg, yFoldOf("zbll")).turns),
        );
  }
});

it("finds a ZBLL algorithm by every spelling it was ever listed under", async () => {
  const { cases } = await loadLayer("zbll");
  const base = new Map(cases.map((c) => [c.id, c]));
  for (const shape of await loadZbll())
    for (const c of await loadZbllGroup(shape)) {
      const known = new Set(
        [...c.algs, ...(c.retiredAlgs ?? [])].flatMap((a) => [
          a.moves,
          ...(a.aliases ?? []),
        ]),
      );
      for (const f of base.get(c.id)?.families ?? [])
        for (const v of f.variants)
          if (!v.retired)
            for (const { moves } of [v, ...(v.aliases ?? [])])
              expect(known.has(moves), `${c.id} ${moves}`).toBe(true);
    }
});

it("the second block: 65 last pairs, no two of them drawn alike", async () => {
  const cases = await loadSecondBlockPairs();
  expect(cases).toHaveLength(65);
  expect(new Set(cases.map((c) => c.pictures?.slot)).size).toBe(65);
  each("sb", cases);
});

it("Winter Variation keeps its cases and defaults, with longer lists", async () => {
  const shipped = await loadTrainerSet("ls-right");
  const longer = await withWinterLists(shipped);
  expect(longer.map((c) => c.id)).toEqual(shipped.map((c) => c.id));
  longer.forEach((c, i) => {
    expect(c.algs[0]).toMatchObject(shipped[i]?.algs[0] ?? {});
    expect(c.algs.length).toBeGreaterThanOrEqual(shipped[i]?.algs.length ?? 0);
  });
  each("wv", longer);
  // Somebody listed a joke for the first case. It is there for whoever chose it only.
  const joke = /^M2 S2 M2 S2/;
  const first = longer.find((c) => c.id === "ls-right-2220");
  expect(first?.algs.some((a) => joke.test(a.moves))).toBe(false);
  expect(first?.retiredAlgs?.some((a) => joke.test(a.moves))).toBe(true);
});
