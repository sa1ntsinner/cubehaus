import { cubeState } from "@cubehaus/cube";
import { expect, test } from "vitest";
import { newLetters } from "../learn/Acts";
import { learnWords } from "../learn/words";
import { alignSetup } from "./drill-resume";
import { loadItems, setUp } from "./F2lDrill";
import { waySaid } from "./f2l-base";

test("Any slot never turns the cube for a person who learns, and every letter is told", async () => {
  const { items } = await loadItems();
  // A letter that turns two layers is told under the moves (Letters).
  const told = (word: string) => newLetters([word], learnWords.en).length > 0;
  const untold: string[] = [];
  const unsolved: string[] = [];
  for (const item of items.values()) {
    for (const turn of ["U"]) {
      const at = setUp(item, "fast", turn, true);
      if (!at) continue;
      const way = item.ways("fast")[0];
      const moves = alignSetup(waySaid(way?.moves ?? "", true), turn);
      for (const line of [at.setup, moves])
        if (
          /[xyzd]/.test(line) ||
          line.split(" ").some((word) => !/^[UDFBRL]/.test(word) && !told(word))
        )
          untold.push(`${item.id}: ${line}`);
      // The way shown gives back the cube the set-up was made from, but for a top turn.
      const done = ["", "U", "U2", "U'"].some((last) =>
        Object.values(
          cubeState(3, [at.setup, moves, last].filter(Boolean).join(" ")),
        ).every((side) => side.every((colour) => colour === side[0])),
      );
      if (!done) unsolved.push(`${item.id}: ${at.setup} / ${moves}`);
    }
  }
  expect(untold).toEqual([]);
  expect(unsolved).toEqual([]);
  // Every case of every set there is: a slow machine takes more than the usual limit.
}, 30_000);

test("a fluent one has the hands' own spelling", async () => {
  expect(waySaid("y U R U' R'", false)).toBe("y U R U' R'");
  expect(waySaid("y U R U' R'", true)).toBe("U B U' B'");
  // No way at all has no letters: an answer told of a `u` that stood nowhere.
  expect(waySaid("", true)).toBe("");
});
