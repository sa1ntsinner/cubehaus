import { beforeEach, expect, test, vi } from "vitest";
import { levelsOf, noteLeft } from "./kept";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
});

test("a place opens where it was left, and each keeps its own", () => {
  expect(levelsOf("practice")).toEqual(["#/trainers"]);
  noteLeft(["#/", "#/trainers", "#/train/pll/learn"]);
  noteLeft(["#/", "#/settings/look", "#/settings/look/sizes"]);
  noteLeft(["#/"]);
  expect(levelsOf("practice")).toEqual(["#/trainers", "#/train/pll/learn"]);
  expect(levelsOf("settings")).toEqual([
    "#/settings/look",
    "#/settings/look/sizes",
  ]);
});

test("a screen opened by its address stands on its place's first screen", () => {
  noteLeft(["#/", "#/settings/account"]);
  // A visit by a link out of another place leaves the mark where it was.
  noteLeft(["#/", "#/progress", "#/settings/data"]);
  expect(levelsOf("settings")).toEqual(["#/settings", "#/settings/account"]);
});

test("what is kept and names no place is not opened", () => {
  sessionStorage.setItem(
    "cubehaus.nav.left",
    JSON.stringify({ progress: ["#/trainers"], compete: 3 }),
  );
  expect(levelsOf("progress")).toEqual(["#/progress"]);
  expect(levelsOf("compete")).toEqual(["#/competition"]);
});
