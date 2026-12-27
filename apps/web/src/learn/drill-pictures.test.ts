import { pictureOf } from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import { loadPlainSet } from "../screens/grouped-sets";
import { RUN_OF } from "./DrillPicture";

test("the picture of a time attack is four cases of its own set", async () => {
  for (const set of ["oll", "pll"] as const) {
    const all = new Map(
      (await loadPlainSet(set)).map((c) => [c.label, pictureOf(c)]),
    );
    for (const [label, stickers] of Object.entries(RUN_OF[set]))
      expect(stickers, label).toBe(all.get(label));
  }
});
