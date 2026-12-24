import { expect, test } from "vitest";
import { parentsOf } from "../places";
import { caseRoute, routeCase, routeSet } from "./practice-stack";

test("an address opened cold names the levels that hold it", () => {
  // Everything there is to learn and to practise stands on Practice.
  const home = "#/trainers";
  expect(parentsOf(home)).toEqual([]);
  expect(parentsOf("#/train")).toEqual([]);
  expect(parentsOf("#/trainers/all")).toEqual([home]);
  expect(parentsOf("#/trainers/worst")).toEqual([home]);
  expect(parentsOf("#/train/pll/learn")).toEqual([home]);
  expect(parentsOf("#/train/pll/drill")).toEqual([home]);
  expect(parentsOf("#/train/cross/learn")).toEqual([home]);
  expect(parentsOf("#/train/cross/drill/cross-4")).toEqual([
    home,
    "#/train/cross/learn",
  ]);
  expect(parentsOf("#/train/f2l/learn/i/put")).toEqual([
    home,
    "#/train/f2l/learn",
  ]);
  expect(parentsOf("#/trainers/slow/practice")).toEqual([home]);
  expect(parentsOf("#/train/ollcp/learn/12")).toEqual([
    home,
    "#/train/ollcp/learn",
  ]);
  expect(parentsOf("#/train/vls/learn/ub-ul")).toEqual([
    home,
    "#/train/vls/learn",
  ]);
  // A group's short set stands on the group; one of a word is the set's own.
  expect(parentsOf("#/train/zbll/drill/t")).toEqual([
    home,
    "#/train/zbll/learn",
    "#/train/zbll/learn/t",
  ]);
  expect(parentsOf("#/train/zbll/drill/new")).toEqual([
    home,
    "#/train/zbll/learn",
  ]);
  expect(parentsOf(caseRoute("ollcp", "12", "a/b"))).toEqual([
    home,
    "#/train/ollcp/learn",
    "#/train/ollcp/learn/12",
  ]);
  expect(parentsOf("#/train/f2l/learn/scdb/3")).toEqual([
    home,
    "#/train/f2l/learn",
  ]);
  expect(parentsOf("#/train/paste")).toEqual([home]);
  expect(parentsOf("#/train/paste/pll/pll-1")).toEqual([
    home,
    "#/train/pll/learn",
    caseRoute("pll", null, "pll-1"),
  ]);
  expect(parentsOf("#/settings/data")).toEqual([]);
  expect(parentsOf("#/settings/look/shown")).toEqual(["#/settings/look"]);
  expect(parentsOf("#/settings/account/verify/x")).toEqual(["#/settings"]);
  expect(parentsOf("#/settings/find/holdMs")).toEqual([]);
  expect(parentsOf("#/u/someone")).toEqual(["#/profile", "#/people"]);
  expect(parentsOf("#/weak")).toEqual([home]);
  expect(parentsOf("#/rooms")).toEqual(["#/competition"]);
  expect(parentsOf("#/progress")).toEqual([]);
});

test("an address names its set and its case", () => {
  expect(routeCase(caseRoute("oll", null, "a/b"))).toBe("a/b");
  expect(routeCase("#/train/oll/learn")).toBeNull();
  expect(routeSet("#/train/two-cll/learn")).toBe("two-cll");
  expect(routeSet("#/train/paste/pll/x")).toBeNull();
  expect(routeSet("#/trainers/pll/practice")).toBeNull();
});
