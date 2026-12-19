import { expect, test } from "vitest";
import { pairRows } from "./f2l-cards";
import { lessonHash, lessonOf } from "./pair-lesson";
import { matchPair, querySlot, speedNumber } from "./pair-search";

test("SpeedCubeDB aliases and stable links resolve to the original four permanent ids", () => {
  expect(new Set(pairRows.map((_, i) => speedNumber(i + 1))).size).toBe(41);
  expect(speedNumber(9)).toBe(1);
  expect(speedNumber(1)).toBe(2);
  for (const [i, row] of pairRows.entries())
    for (const c of row) {
      expect(
        lessonOf(`#/train/f2l/learn/scdb/${speedNumber(i + 1)}/${c.slot}`)?.id,
      ).toBe(c.id);
      for (let angle = 0; angle < 4; angle++)
        expect(lessonOf(lessonHash(c.id, angle))).toMatchObject({
          id: c.id,
          set: c.set,
          angle,
          legacy: false,
        });
    }
});
test("reject an unknown id or slot and gracefully handle a future schema", () => {
  for (const route of [
    "scdb/0/FR",
    "scdb/42/FL",
    "scdb/3/F",
    "v1/f2l-9999/2",
    "v1/f2l-0101/5",
    "v1/f2l-0101/0/other",
  ])
    expect(lessonOf("#/train/f2l/learn/" + route)).toBeNull();
  expect(lessonOf("#/train/f2l/learn/v2/f2l-0101/2")).toMatchObject({
    id: "f2l-0101",
    legacy: true,
    angle: null,
  });
});
test("numbers need a namespace only when ambiguous", () => {
  const found = (q: string) =>
    pairRows.flatMap((_, i) => (matchPair(i + 1, q) ? [i + 1] : []));
  expect(found("1")).toEqual([1, 9]);
  expect(found("scdb 1")).toEqual([9]);
  expect(found("SpeedCubeDB #2")).toEqual([1]);
  expect(found("F2L 1")).toEqual([1]);
  expect(found("FR")).toHaveLength(41);
  expect(querySlot("левый задний")).toBe("BL");
  expect(querySlot("front right")).toBe("FR");
});
