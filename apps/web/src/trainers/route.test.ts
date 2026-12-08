import { describe, expect, it } from "vitest";
import { activityScreen } from "../activity/recorder";
import { MORE_SETS } from "./cube-sets";
import { cubeSetOf, parseTrainersRoute } from "./route";

describe("the trainers' addresses", () => {
  it("reads the tab, the set and the way", () => {
    expect(parseTrainersRoute("#/trainers/pll/practice")).toEqual({
      id: "pll",
      mode: "practice",
      set: "pll",
      way: null,
    });
    expect(parseTrainersRoute("#/trainers/oll/practice/cube").way).toBe("cube");
    expect(parseTrainersRoute("#/trainers/coll/guide")).toMatchObject({
      id: "coll",
      way: "cube",
    });
    for (const set of MORE_SETS)
      expect(parseTrainersRoute(`#/trainers/${set}/practice`)).toMatchObject({
        id: "more",
        set,
        way: "cube",
      });
    for (const bare of ["#/trainers", "#/trainers/", "#/trainers//guide"])
      expect(parseTrainersRoute(bare)).toMatchObject({
        id: "cross",
        set: null,
      });
    expect(parseTrainersRoute("#/trainers//guide").mode).toBe("guide");
    expect(parseTrainersRoute("#/trainers/nonsense")).toMatchObject({
      id: "cross",
      set: null,
    });
  });
  it("names the set drilled on the cube, and nothing for a quiz or a guide", () => {
    expect(cubeSetOf("#/trainers/pll/practice/cube")).toBe("pll");
    expect(cubeSetOf("#/trainers/pll/practice/recognise")).toBeNull();
    expect(cubeSetOf("#/trainers/f2l-left/practice")).toBe("f2l-left");
    expect(cubeSetOf("#/trainers/coll/guide")).toBeNull();
    expect(cubeSetOf("#/trainers/cross/practice")).toBeNull();
  });
  it("records the dock's bare address as the Cross it shows", () => {
    for (const bare of [
      "#/trainers",
      "#/trainers/",
      "#/trainers/nonsense/practice",
    ])
      expect(activityScreen(bare, null)).toEqual({
        section: "cross",
        event: "333",
      });
    expect(activityScreen("#/trainers/slow/practice", null)).toEqual({
      section: "slow",
      event: "333",
    });
  });
  it("counts a drill on the cube as the algorithm drill in the activity record", () => {
    expect(activityScreen("#/trainers/oll/practice/cube", null)).toEqual({
      section: "drill",
      event: "333",
    });
    expect(activityScreen("#/trainers/two-pbl/practice", null)).toEqual({
      section: "drill",
      event: "222",
    });
    expect(activityScreen("#/trainers/oll/practice/recognise", null)).toEqual({
      section: "oll",
      event: "333",
    });
  });
});
