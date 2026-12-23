import { expect, test } from "vitest";
import { pairRows } from "./f2l-cards";
import { lessonHash, lessonOf } from "./pair-lesson";
import { matchPair, querySlot } from "./pair-search";

test("numbered links and stable links resolve to the original four permanent ids", () => {
  // Links sent before the app took the common numbers open the same cases as then.
  for (const [number, id] of [
    [1, "f2l-0210"],
    [2, "f2l-0101"],
    [41, "f2l-4281"],
  ] as const)
    expect(lessonOf(`#/train/f2l/learn/scdb/${number}`)?.id).toBe(id);
  for (const [i, row] of pairRows.entries())
    for (const c of row) {
      expect(lessonOf(`#/train/f2l/learn/scdb/${i + 1}/${c.slot}`)?.id).toBe(
        c.id,
      );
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
test("a number finds its one case, however it is written", () => {
  const found = (q: string) =>
    pairRows.flatMap((_, i) => (matchPair(i + 1, q) ? [i + 1] : []));
  for (const query of ["1", "F2L 1", "f2l1", "scdb 1", "SpeedCubeDB #1"])
    expect(found(query)).toEqual([1]);
  expect(found("FR")).toHaveLength(41);
  expect(querySlot("левый задний")).toBe("BL");
  expect(querySlot("front right")).toBe("FR");
});
