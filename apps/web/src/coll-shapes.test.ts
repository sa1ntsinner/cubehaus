import { trainerSet } from "@cubehaus/algs";
import { expect, test } from "vitest";
import { collNote, firstCollPick } from "./coll-shapes";
import { texts } from "./text";

const coll = trainerSet("coll");

test("the case each note names is the one marked to take first, and is short", () => {
  for (const [group, label] of [
    ["S", "S 5"],
    ["AS", "AS 4"],
  ] as const) {
    const worth = coll.filter(
      (c) => c.group === group && collNote("coll", c) === "worth",
    );
    expect(worth.map((c) => c.label)).toEqual([label]);
    expect(worth[0]?.algs[0]?.moves.split(" ")).toHaveLength(7);
    for (const lang of ["en", "ru"] as const)
      expect(texts[lang].train.collNotes[group]).toContain(label);
  }
});

test("only COLL's Sune and Anti-Sune cases carry a note", () => {
  for (const c of coll)
    expect(collNote("coll", c) !== null, c.label).toBe(/^A?S /.test(c.label));
  for (const c of trainerSet("cmll")) expect(collNote("cmll", c)).toBeNull();
});

test("a new learner's COLL drill leaves those cases out; anybody else's is as it was", () => {
  const first = firstCollPick("coll", coll, 0, []);
  const off = coll.filter((c) => !first?.has(c.id)).map((c) => c.label);
  expect(off).toEqual(
    coll
      .map((c) => c.label)
      .filter((l) => /^A?S /.test(l) && l !== "S 5" && l !== "AS 4"),
  );
  const sune = coll.find((c) => c.label === "S 2");
  const other = coll.find((c) => c.label === "T 1");
  if (!sune || !other) throw new Error("no case");
  expect(firstCollPick("coll", coll, 1, [])).toBeNull();
  expect(firstCollPick("coll", coll, 0, [{ caseId: sune.id }])).toBeNull();
  expect(firstCollPick("coll", coll, 0, [{ caseId: other.id }])).toEqual(first);
  expect(firstCollPick("cmll", trainerSet("cmll"), 0, [])).toBeNull();
});
