import { expect, test } from "vitest";
import { originOf, trainersAfter, wayBack } from "./trainers-return";

test("the trainers remember a screen other than the timer they were opened from", () => {
  const today = trainersAfter(null, "#/today", "#/trainers/pll/practice", 1);
  expect(today).toEqual({ origin: "today", route: "#/today", depth: 1 });
  expect(trainersAfter(null, "#/", "#/trainers", 0)).toBeNull();
  expect(trainersAfter(null, "#/train/pll/drill", "#/trainers", 2)).toEqual({
    origin: "algorithms",
    route: "#/train/pll/drill",
    depth: 2,
  });
  expect(originOf("#/weak")).toBe("weak");
  expect(originOf("#/settings/look")).toBeNull();
});

test("it is kept across the trainers' own steps and forgotten once they are left", () => {
  const from = trainersAfter(null, "#/today", "#/trainers/cross/practice", 1);
  const kept = trainersAfter(
    from,
    "#/trainers/cross/practice",
    "#/trainers/pll/guide",
    2,
  );
  expect(kept).toBe(from);
  expect(trainersAfter(kept, "#/trainers/pll/guide", "#/today", 3)).toBeNull();
  expect(trainersAfter(kept, "#/trainers/pll/guide", "#/", 3)).toBeNull();
});

test("the way back steps over the trainers' entries, or replaces the address with no timer behind", () => {
  const from = { origin: "today" as const, route: "#/today", depth: 1 };
  expect(wayBack(from, 4)).toEqual({ steps: 3 });
  expect(wayBack({ ...from, depth: 0 }, 0)).toEqual({ replace: "#/today" });
  // Reached again some other way (Forward), the entry is not over its origin.
  expect(wayBack(from, 1)).toEqual({ replace: "#/today" });
});
