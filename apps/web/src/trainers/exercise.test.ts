import { expect, it } from "vitest";
import { beginExercise, exerciseCase, moveExercise } from "./exercise";

it("pins the requested case for this visit only, even outside Mine", () => {
  const route = "#/trainers/f2l-back/practice";
  beginExercise(route, [], undefined, { set: "f2l-back", caseId: "br-7" });
  expect(exerciseCase("f2l-back", [{ id: "br-7" }])).toBe("br-7");
  expect(exerciseCase("f2l", [{ id: "br-7" }])).toBeNull();
  expect(exerciseCase("f2l-back", [])).toBeNull();
  moveExercise("#/");
  expect(exerciseCase("f2l-back", [{ id: "br-7" }])).toBeNull();
});
