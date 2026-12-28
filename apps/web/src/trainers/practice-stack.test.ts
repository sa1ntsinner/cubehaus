import { expect, test } from "vitest";
import { parentsOf } from "../places";
import { caseRoute, routeCase, routeSet } from "./practice-stack";

test("an address opened cold names the levels that hold it", () => {
  // Everything there is to learn and to practise stands on Practice.
  const practice = "#/trainers";
  const home = "#/trainers/learn";
  for (const each of [
    "",
    "/learn",
    "/exercises",
    // The first screens of older builds.
    "/mistakes",
    "/review",
    "/worst",
    // And the page the other sets had.
    "/sets",
  ])
    expect(parentsOf(`${practice}${each}`)).toEqual([]);
  expect(parentsOf("#/train")).toEqual([]);
  expect(parentsOf("#/train/an-old-name")).toEqual([]);
  expect(parentsOf("#/trainers/all")).toEqual([practice]);
  // Find opened inside a set stands on it.
  expect(parentsOf("#/trainers/all/pll")).toEqual([home, "#/train/pll/learn"]);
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
  for (const route of [
    "slow/practice",
    "cross/practice/pair",
    "xcross/practice",
    "f2l/practice/keyhole",
  ])
    expect(parentsOf(`#/trainers/${route}`)).toEqual([`${practice}/exercises`]);
  for (const set of ["f2l", "coll"])
    expect(parentsOf(`#/trainers/${set}/practice`)).toEqual([
      home,
      `#/train/${set}/learn`,
    ]);
  // A set drilled in several ways has a page of them; its guide stands there too.
  expect(parentsOf("#/trainers/review/pll")).toEqual([
    home,
    "#/train/pll/learn",
  ]);
  expect(parentsOf("#/trainers/pll/guide/two-blocks")).toEqual([
    home,
    "#/train/pll/learn",
    "#/trainers/review/pll",
    "#/trainers/pll/guide",
  ]);
  for (const route of ["pll/practice/attack", "pll/guide"])
    expect(parentsOf(`#/trainers/${route}`)).toEqual([
      home,
      "#/train/pll/learn",
      "#/trainers/review/pll",
    ]);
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
  ]);
  expect(parentsOf("#/settings/data")).toEqual([]);
  expect(parentsOf("#/settings/look/shown")).toEqual(["#/settings/look"]);
  expect(parentsOf("#/settings/account/verify/x")).toEqual(["#/settings"]);
  expect(parentsOf("#/gear/pros/leo-borromeo")).toEqual(["#/settings/timer"]);
  expect(parentsOf("#/gear/mine")).toEqual(["#/settings/timer", "#/gear"]);
  expect(parentsOf("#/settings/find/holdMs")).toEqual([]);
  expect(parentsOf("#/u/someone")).toEqual(["#/people"]);
  expect(parentsOf("#/weak")).toEqual([]);
  expect(parentsOf("#/rooms")).toEqual([]);
  expect(parentsOf("#/progress")).toEqual([]);
});

test("an address names its set and its case", () => {
  expect(routeCase(caseRoute("oll", null, "a/b"))).toBe("a/b");
  expect(routeCase("#/train/oll/learn")).toBeNull();
  expect(routeSet("#/train/two-cll/learn")).toBe("two-cll");
  expect(routeSet("#/train/paste/pll/x")).toBeNull();
  expect(routeSet("#/trainers/pll/practice")).toBeNull();
  // The two levels an exercise or a lesson's screen opened cold stands on.
  expect(routeSet("#/trainers/review/oll")).toBe("oll");
  expect(routeSet("#/trainers/pll/guide")).toBe("pll");
  expect(routeSet("#/trainers/review")).toBeNull();
  expect(routeSet("#/trainers/cross/guide")).toBeNull();
});
