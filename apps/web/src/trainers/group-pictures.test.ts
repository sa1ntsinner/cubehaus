import { trainerSet } from "@cubehaus/algs";
import { groupOf, PLL_GROUP_IDS } from "@cubehaus/algs/pll-tree";
import { viewOf } from "@cubehaus/algs/recognition";
import { expect, test } from "vitest";
import { PLL_SIGNS } from "./group-pictures";

test("a PLL group's picture shows a view of its own group, and no two are alike", () => {
  const views = trainerSet("pll").flatMap((c) =>
    [0, 1, 2, 3].map((turns) => viewOf(c, turns)),
  );
  for (const group of PLL_GROUP_IDS) {
    const sign = PLL_SIGNS[group];
    const shown = views.filter((view) =>
      [...sign].every((letter, i) => letter === "x" || view[9 + i] === letter),
    );
    expect(
      shown.some((view) => groupOf(view) === group),
      group,
    ).toBe(true);
  }
  expect(new Set(Object.values(PLL_SIGNS)).size).toBe(PLL_GROUP_IDS.length);
});
