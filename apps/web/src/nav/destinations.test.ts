import { expect, test } from "vitest";
import { F2L_SETS, MORE_SETS } from "../trainers/cube-sets";
import { destinationOf, isActivity, isFirst, keptLevels } from "./destinations";

test("every address belongs to one of the five places", () => {
  for (const [route, place] of [
    ["", "timer"],
    ["#/", "timer"],
    ["#/commands", "timer"],
    ["#/rooms/practice", "timer"],
    ["#/trainers", "practice"],
    ["#/trainers/cross/practice", "practice"],
    ["#/train/pll/learn", "practice"],
    ["#/today", "practice"],
    ["#/weak", "practice"],
    ["#/progress", "progress"],
    ["#/competition", "compete"],
    ["#/rooms", "compete"],
    ["#/people", "compete"],
    ["#/u/anna", "compete"],
    ["#/settings/look/sizes", "settings"],
    ["#/profile/edit", "settings"],
    ["#/gear/setup", "settings"],
    ["#/gear/mine", "settings"],
  ])
    expect([route, destinationOf(route as string)]).toEqual([route, place]);
});

test("a place is come back to at its own last screen, never in the middle of a drill", () => {
  expect(keptLevels(["#/", "#/trainers", "#/train/pll/learn"])).toEqual([
    "#/trainers",
    "#/train/pll/learn",
  ]);
  // Opened from the timer itself.
  expect(keptLevels(["#/", "#/weak"])).toEqual(["#/weak"]);
  expect(keptLevels(["#/", "#/trainers", "#/trainers/pll/practice"])).toEqual([
    "#/trainers",
  ]);
  // The day's plan opened by its key is not where Practice was left.
  expect(keptLevels(["#/", "#/today"])).toEqual([]);
  expect(keptLevels(["#/", "#/trainers", "#/today"])).toEqual([
    "#/trainers",
    "#/today",
  ]);
  // A level inside a screen shares its address.
  expect(keptLevels(["#/", "#/progress", "#/progress"])).toEqual([
    "#/progress",
  ]);
  expect(keptLevels(["#/"])).toEqual([]);
  expect(isActivity(`#/rooms/${"a".repeat(32)}`)).toBe(true);
  expect(isActivity("#/rooms")).toBe(false);
  for (const exercise of ["cross", "xcross", "pair", "slow"])
    expect(isActivity(`#/trainers/${exercise}`)).toBe(true);
  for (const section of ["learn", "exercises", "all"])
    expect(isActivity(`#/trainers/${section}`)).toBe(false);
});

test("every exercise has its foot to itself, by its bare address too", () => {
  for (const id of [
    ...["cross", "xcross", "pair", "slow", "pll", "oll", "more"],
    ...["oh-pll", "oh-pll-right", "oh-oll", "oh-oll-right"],
    ...F2L_SETS,
    ...MORE_SETS,
  ]) {
    expect(isActivity(`#/trainers/${id}`), id).toBe(true);
    expect(isActivity(`#/trainers/${id}/practice`), id).toBe(true);
    expect(isActivity(`#/trainers/${id}/guide`), id).toBe(false);
  }
  for (const page of ["learn", "exercises", "all", "all/pll", "sets"])
    expect(isActivity(`#/trainers/${page}`), page).toBe(false);
  for (const set of ["pll", "oll"])
    expect(isActivity(`#/trainers/review/${set}`), set).toBe(false);
  expect(isActivity("#/trainers")).toBe(false);
});

test("a section of the first screen is still the first screen", () => {
  expect(isFirst("#/settings/look")).toBe(true);
  expect(isFirst("#/settings/account")).toBe(false);
  expect(isFirst("#/progress")).toBe(true);
});

test("a screen reached by a link from another place is not where its own place was left", () => {
  expect(keptLevels(["#/", "#/progress", "#/settings/account"])).toEqual([]);
  expect(
    keptLevels(["#/", "#/progress", "#/profile", "#/settings/account"]),
  ).toEqual([]);
  expect(keptLevels(["#/", "#/settings", "#/settings/account"])).toEqual([
    "#/settings",
    "#/settings/account",
  ]);
  expect(keptLevels(["#/settings/look"])).toEqual(["#/settings/look"]);
});

test("a used link and a provider's answer are never what Settings comes back to", () => {
  const token = "a".repeat(64);
  for (const route of [
    `verify/${token}`,
    `reset/${token}`,
    "oauth/failed",
    "oauth/ok",
    "passkey",
  ])
    expect(keptLevels(["#/", `#/settings/account/${route}`])).toEqual([
      "#/settings/account",
    ]);
  expect(
    keptLevels([
      "#/",
      "#/settings",
      "#/settings/account",
      `#/settings/account/verify/${token}`,
    ]),
  ).toEqual(["#/settings", "#/settings/account"]);
});
