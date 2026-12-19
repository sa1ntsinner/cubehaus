import { expect, it } from "vitest";
import type { DaySnapshot } from "./days";
import { milestones } from "./milestones";

it("counts days once, excluding rest, ceilings, incomplete and future days", () => {
  const goal = { id: "a", kind: "solves" as const, done: 2, target: 2 };
  const entries = new Map<string, DaySnapshot>([
    ["03", { goals: [goal, goal] }],
    ["01", { goals: [goal], rest: true }],
    ["02", { goals: [{ ...goal, bound: "max" }] }],
    ["04", { goals: [{ ...goal, done: 1 }] }],
    ["05", { goals: [goal] }],
  ]);
  expect(milestones(entries, "04")).toEqual({
    count: 1,
    reached: [{ target: 1, day: "03" }],
    next: 7,
  });
});
it("dates awards chronologically across gaps", () => {
  const days = new Map<string, DaySnapshot>(
    Array.from(
      "8734561",
      (day) =>
        [
          day,
          { goals: [{ id: "a", kind: "solves" as const, target: 1, done: 2 }] },
        ] as [string, DaySnapshot],
    ),
  );
  expect(milestones(days, "9").reached).toEqual([
    { target: 1, day: "1" },
    { target: 7, day: "8" },
  ]);
});
