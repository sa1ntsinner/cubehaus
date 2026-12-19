import { expect, test } from "vitest";
import {
  beginExercise,
  exerciseChoice,
  exercisePair,
  moveExercise,
} from "./exercise";
import { resumeRoute } from "./practice-start";

test("the shortcut only opens visible, valid practice routes", () => {
  for (const path of [
    "pll/practice/recognise",
    "xcross/practice",
    "f2l/practice/keyhole",
    "four-l2e/practice",
    "oh-oll/practice",
  ]) {
    const hash = `#/trainers/${path}`;
    expect(resumeRoute(hash, [])).toBe(hash);
  }
  for (const path of [
    "poll/guide",
    "cross/guide",
    "nonsense/practice",
    "constructor/practice",
    "cross/practice#x",
    "pll/practice/invalid",
  ])
    expect(resumeRoute(`#/trainers/${path}`, [])).toBeNull();
  for (const path of ["oh-oll/practice", "pair/practice", "coll/practice"])
    expect(
      resumeRoute(`#/trainers/${path}`, ["oll", "f2l", "coll"]),
    ).toBeNull();
});
test("one-off choices survive canonicalisation but expire on leaving", () => {
  const route = "#/trainers/cross/practice";
  beginExercise(`${route}/cross`, [["trainers.cross.level", "eight"]]);
  moveExercise(`${route}/cross`);
  moveExercise(route);
  expect(exerciseChoice("trainers.cross.level")).toBe("eight");
  expect(exerciseChoice("trainers.cross.mode")).toBe("cross");
  moveExercise("#/weak");
  moveExercise(route);
  expect(exerciseChoice("trainers.cross.level")).toBeUndefined();
  beginExercise("#/trainers/pll/practice/recognise/bars", []);
  expect(exerciseChoice("trainers.pll.group")).toBe("bars");
  moveExercise("#/trainers/oll/practice");
  expect(exerciseChoice("trainers.pll.group")).toBeUndefined();
});

test("keeps only the confused pair for this visit, in catalogue order", () => {
  const all = [{ id: "g" }, { id: "b" }, { id: "a" }];
  const route = "#/trainers/pll/practice/recognise";
  beginExercise(`${route}/all`, [], ["a", "b"]);
  moveExercise(route);
  expect(exercisePair(all)).toEqual(all.slice(1));
  expect(exercisePair(all.slice(0, 2))).toBeNull();
  moveExercise("#/weak");
  expect(exercisePair(all)).toBeNull();
});
