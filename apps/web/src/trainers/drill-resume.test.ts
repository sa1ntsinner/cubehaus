import { cubeState } from "@cubehaus/cube";
import { expect, test } from "vitest";
import {
  alignSetup,
  decodeDrill,
  delayCase,
  drawDelayed,
  leadFor,
} from "./drill-resume";
import { inverse } from "./f2l-base";

test("a requested case waits two draws, once, and never starves in a small set", () => {
  const pending = delayCase([], "a");
  expect(drawDelayed(pending, ["a", "b", "c"])).toEqual({
    next: null,
    allowed: ["b", "c"],
    pending: [{ id: "a", wait: 1 }],
  });
  const second = drawDelayed([{ id: "a", wait: 1 }], ["a", "c"]);
  expect(second.allowed).toEqual(["c"]);
  expect(drawDelayed(second.pending, ["a", "b", "c"]).next).toBe("a");
  expect(drawDelayed(pending, ["a"]).next).toBe("a");
  expect(drawDelayed(pending, ["c"]).pending).toEqual([]);
});
test("a tab may resume the same pool today without importing a clock or result", () => {
  const data = {
    scope: "scope",
    day: 100,
    queue: ["a", "b"],
    reviewed: ["c"],
    repeat: [],
    pending: [{ id: "a", wait: 1 }],
    current: {
      caseId: "b",
      auf: 2,
      colour: 0,
      scramble: "R U R'",
      elapsed: 100,
    },
  };
  const read = (raw: unknown) =>
    decodeDrill(JSON.stringify(raw), "scope", 100, new Set(["a", "b", "c"]));
  expect(read(data)?.current).toEqual({
    caseId: "b",
    auf: 2,
    colour: 0,
    scramble: "R U R'",
  });
  for (const invalid of [
    null,
    {},
    { ...data, queue: ["wrong"] },
    { ...data, day: 101 },
    { ...data, scope: "another" },
    { ...data, current: { ...data.current, auf: 9 } },
  ])
    expect(read(invalid)).toBeNull();
});
test("algorithm setup accounts for the presented AUF and a 2×2 rotation", () => {
  expect(leadFor({ turns: 1, rotation: 3 }, 3)).toBe("U2 y'");
  expect(leadFor({ turns: 1, rotation: 0 }, 1)).toBe("");
  for (const turn of ["", "U", "U2", "U'"]) {
    const moves = "U R U' R'";
    expect(
      cubeState(
        3,
        [inverse(moves), turn, alignSetup(moves, turn)]
          .filter(Boolean)
          .join(" "),
      ),
    ).toEqual(cubeState(3, ""));
  }
});
test("a chosen variant leads the compatible suggestions without changing their order", async () => {
  const { preferVariant } = await import("./drill-resume");
  const ways = [
    { moves: "R U R'", variant: { moves: "R U R'" } },
    {
      moves: "U F' U F",
      variant: { moves: "F' U F", aliases: [{ moves: "U2 F' U F" }] },
    },
  ];
  expect(preferVariant(ways, "F' U F")).toEqual([ways[1], ways[0]]);
  expect(preferVariant(ways, "U2 F' U F")).toEqual([ways[1], ways[0]]);
  expect(preferVariant(ways, "unknown")).toEqual(ways);
});
test("all 41 F2L cards in all four slots solve from every presented angle", async () => {
  const { pairRows } = await import("../f2l-cards");
  const { loadBase, ranked } = await import("@cubehaus/algs/base");
  const { crossSolved, slotsSolved } = await import("@cubehaus/cube/pieces");
  let cards = 0;
  for (const set of ["f2l", "f2l-left", "f2l-back", "f2l-back-left"] as const) {
    const base = await loadBase(set);
    for (const card of pairRows.flat().filter((c) => c.set === set)) {
      const entry = base.cases.find((e) => e.id === card.id);
      if (!entry) throw Error(card.id);
      const ways = ranked(set, entry, "fast").slice(0, 3);
      const best = ways[0];
      if (!best) throw Error(card.id);
      for (const turn of ["", "U", "U2", "U'"]) {
        for (const way of ways) {
          const line = [inverse(best.moves), turn, alignSetup(way.moves, turn)]
            .filter(Boolean)
            .join(" ");
          const done = cubeState(3, line);
          expect(
            crossSolved(done) && slotsSolved(done).length === 4,
            `${card.id} ${line}`,
          ).toBe(true);
        }
      }
      cards++;
    }
  }
  expect(cards).toBe(164);
});
