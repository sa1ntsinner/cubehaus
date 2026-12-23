import { expect, test } from "vitest";
import { parentsOf } from "../places";
import { caseRoute, routeCase, routeSet } from "./practice-stack";

test("an address opened cold names the levels that hold it", () => {
  // Algorithms and Practice are two places: neither holds the other.
  expect(parentsOf("#/trainers")).toEqual([]);
  expect(parentsOf("#/train/pll/learn")).toEqual([]);
  expect(parentsOf("#/train/pll/drill")).toEqual([]);
  expect(parentsOf("#/trainers/slow/practice")).toEqual(["#/trainers"]);
  expect(parentsOf("#/train/ollcp/learn/12")).toEqual(["#/train/ollcp/learn"]);
  expect(parentsOf("#/train/vls/learn/ub-ul")).toEqual(["#/train/vls/learn"]);
  expect(parentsOf(caseRoute("ollcp", "12", "a/b", "drill"))).toEqual([
    "#/train/ollcp/learn",
    "#/train/ollcp/learn/12",
    caseRoute("ollcp", "12", "a/b"),
  ]);
  expect(parentsOf("#/train/f2l/learn/scdb/3")).toEqual(["#/train/f2l/learn"]);
  expect(parentsOf("#/train/paste")).toEqual(["#/train"]);
  expect(parentsOf("#/train/paste/pll/pll-1")).toEqual([
    "#/train/pll/learn",
    caseRoute("pll", null, "pll-1"),
  ]);
  expect(parentsOf("#/settings/data")).toEqual([]);
  expect(parentsOf("#/settings/look/shown")).toEqual(["#/settings/look"]);
  expect(parentsOf("#/settings/account/verify/x")).toEqual(["#/settings"]);
  expect(parentsOf("#/settings/find/holdMs")).toEqual([]);
  expect(parentsOf("#/u/someone")).toEqual(["#/profile", "#/people"]);
  expect(parentsOf("#/weak")).toEqual(["#/today"]);
  expect(parentsOf("#/rooms")).toEqual(["#/competition"]);
  expect(parentsOf("#/progress")).toEqual([]);
});

test("an address of Algorithms names its set and its case", () => {
  expect(routeCase(caseRoute("oll", null, "a/b"))).toBe("a/b");
  expect(routeCase("#/train/oll/learn")).toBeNull();
  expect(routeSet("#/train/two-cll/learn")).toBe("two-cll");
  expect(routeSet("#/train/paste/pll/x")).toBeNull();
  expect(routeSet("#/trainers/pll/practice")).toBeNull();
});
