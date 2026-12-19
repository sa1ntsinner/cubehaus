import { trainerSet } from "@cubehaus/algs";
import { expect, test } from "vitest";
import { catalogueGroups, previewFace } from "./catalogue";

for (const set of ["coll", "cmll"] as const)
  test(`${set} has a consistent recognition angle per shape`, () => {
    const cases = trainerSet(set);
    const groups = catalogueGroups(set, cases, false);
    expect(groups.slice(0, 4).map((g) => g.name)).toEqual([
      "T",
      "L",
      "Sune",
      "Anti-Sune",
    ]);
    expect(groups.slice(0, 6).map((g) => g.cases.length)).toEqual([
      6, 6, 6, 6, 6, 6,
    ]);
    for (const group of groups) {
      const faces = group.cases.map((c) => previewFace(set, c) ?? "");
      expect(
        new Set(faces.map((face) => face.replace(/[^U]/g, "."))).size,
      ).toBe(1);
      if (group.id === "S" || group.id === "AS")
        expect(faces.every((f) => f[8] === "U")).toBe(true);
    }
  });
for (const set of [
  "f2l",
  "f2l-left",
  "oll",
  "pll",
  "two-cll",
  "ls-right",
  "four-parity",
  "coll",
  "cmll",
] as const)
  test(`${set} keeps every case once`, () => {
    const cases = trainerSet(set);
    const groups = catalogueGroups(set, cases, true);
    expect(groups.flatMap((g) => g.cases.map((c) => c.id)).sort()).toEqual(
      cases.map((c) => c.id).sort(),
    );
    if (set === "f2l")
      expect(groups.map((g) => g.cases.length)).toEqual([2, 22, 6, 6, 5]);
  });
for (const set of ["two-cll", "two-adj", "two-diag"] as const)
  test(`${set} groups by corner shape, including adjacent and diagonal swaps`, () => {
    const groups = catalogueGroups(set, trainerSet(set), false);
    expect(groups.map((g) => g.id)).toEqual([
      "T",
      "L",
      "S",
      "AS",
      "U",
      "Pi",
      "H",
      "O",
    ]);
    for (const group of groups) {
      const masks = group.cases.map((c) =>
        previewFace(set, c)?.slice(0, 12).replace(/[^U]/g, "."),
      );
      expect(new Set(masks).size).toBe(1);
      if (group.id === "S" || group.id === "AS")
        expect(masks.every((m) => m?.[3] === "U")).toBe(true);
    }
  });
