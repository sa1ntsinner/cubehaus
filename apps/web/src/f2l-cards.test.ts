import { loadBase, pairSets } from "@cubehaus/algs/base";
import { f2lOrder, loadTrainerSet } from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import { pairRow, pairRows } from "./f2l-cards";

test("the 41 learning numbers address the same 164 permanent cards in both catalogues", async () => {
  expect(pairRows).toHaveLength(41);
  const ids = new Set<string>();
  for (const [i, row] of pairRows.entries()) {
    expect(row.map((c) => c.slot)).toEqual(["FL", "FR", "BL", "BR"]);
    for (const c of row) {
      expect(pairRow(c.id)).toBe(row);
      const set = pairSets[c.slot];
      expect(f2lOrder(set)[i]?.id).toBe(c.id);
      expect((await loadTrainerSet(set)).some((a) => a.id === c.id)).toBe(true);
      ids.add(c.id);
    }
  }
  expect(ids.size).toBe(164);
  for (const set of Object.values(pairSets)) {
    for (const c of (await loadBase(set)).cases)
      expect(ids.has(c.id)).toBe(c.tags.includes("basic"));
  }
  expect(pairRow("pll-test")).toBeUndefined();
});

test("every group shares a view at each AUF, matching the active algorithm", async () => {
  const { pairAngle, pairPictureAt } = await import("./f2l-cards");
  const { pictureOf } = await import("@cubehaus/algs/trainer");
  const data = new Map(
    (
      await Promise.all(
        Object.values(pairSets).map((set) => loadTrainerSet(set)),
      )
    )
      .flat()
      .map((c) => [c.id, c]),
  );
  for (const row of pairRows) {
    for (const active of row) {
      const c = data.get(active.id);
      if (!c) throw Error(active.id);
      for (let turns = 0; turns < 4; turns++) {
        const angle = pairAngle(c, turns);
        // The same picture, and the centre of the top in its colour.
        const drawn = pictureOf(c, turns);
        expect(pairPictureAt(active, angle)).toBe(
          `${drawn.slice(0, 4)}U${drawn.slice(5)}`,
        );
        const normalized = row.map((card) => {
          const image = pairPictureAt(card, angle);
          const left = card.slot.endsWith("L");
          const indices = left
            ? [
                0, 3, 6, 1, 4, 7, 2, 5, 8, 20, 19, 18, 23, 22, 21, 26, 25, 24,
                11, 10, 9, 14, 13, 12, 17, 16, 15,
              ]
            : Array.from({ length: 27 }, (_, i) => i);
          const sides = { FL: "LF", FR: "FR", BL: "BL", BR: "RB" }[card.slot];
          return indices
            .map((i) =>
              image[i] === sides[0]
                ? "A"
                : image[i] === sides[1]
                  ? "C"
                  : image[i],
            )
            .join("");
        });
        expect(new Set(normalized).size, active.id).toBe(1);
      }
    }
  }
});
