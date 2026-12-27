import { expect, test } from "vitest";
import { loadPlainSet } from "../screens/grouped-sets";
import type { Know } from "./know";
import { firstCases, startsHere, wallGroups } from "./sets";
import { learnWords } from "./words";

const some =
  (known: readonly string[], as: Know = "known") =>
  (id: string): Know =>
    known.includes(id) ? as : "new";

for (const set of ["oll", "pll"] as const)
  test(`${set}: the short path is for a person who has none of the rest yet`, async () => {
    const cases = await loadPlainSet(set);
    const first = firstCases(set, cases).map((c) => c.id);
    const rest = cases.map((c) => c.id).filter((id) => !first.includes(id));
    // Nothing known and no quick solves: here it begins.
    expect(startsHere(set, cases, some([]), false)).toBe(true);
    // One of the first ones known does not end it: the others of them are still ahead.
    expect(startsHere(set, cases, some(first.slice(0, 1)), false)).toBe(true);
    // All of them known, or one of the rest: it is behind.
    expect(startsHere(set, cases, some(first), false)).toBe(false);
    expect(startsHere(set, cases, some(rest.slice(0, 1)), false)).toBe(false);
    // The rest only being learnt says nothing yet.
    expect(
      startsHere(set, cases, some(rest.slice(0, 1), "learning"), false),
    ).toBe(true);
    // Solves this quick are not made with six algorithms, whatever was marked here.
    expect(startsHere(set, cases, some([]), true)).toBe(false);
  });

test("without the short path a set is its own groups, every case once", async () => {
  for (const set of ["oll", "pll"] as const) {
    const cases = await loadPlainSet(set);
    for (const starter of [true, false]) {
      const groups = wallGroups(set, cases, false, learnWords.en, starter);
      expect(groups.some((group) => group.id === "2-look")).toBe(starter);
      expect(
        groups
          .flatMap((group) => group.cases)
          .map((c) => c.id)
          .sort(),
      ).toEqual(cases.map((c) => c.id).sort());
    }
  }
});

test("other sets have no short path", async () => {
  const cases = await loadPlainSet("coll");
  expect(startsHere("coll", cases, some([]), false)).toBe(false);
});
