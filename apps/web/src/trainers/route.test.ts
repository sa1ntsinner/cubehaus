import { describe, expect, it } from "vitest";
import { activityScreen } from "../activity/recorder";
import { F2L_SETS, MORE_SETS } from "./cube-sets";
import {
  cubeSetOf,
  handOf,
  handSet,
  parseTrainersRoute,
  stageOf,
  tabOf,
} from "./route";

describe("the trainers' addresses", () => {
  it("reads the tab, the set and the way", () => {
    expect(parseTrainersRoute("#/trainers/pll/practice")).toEqual({
      id: "pll",
      mode: "practice",
      set: "pll",
      way: null,
      group: null,
    });
    expect(parseTrainersRoute("#/trainers/oll/practice/cube").way).toBe("cube");
    // COLL is one of More's sets since 2026-12-16; its address is unchanged.
    expect(parseTrainersRoute("#/trainers/coll/guide")).toMatchObject({
      id: "more",
      set: "coll",
      way: "cube",
    });
    // F2L: its own parts, a slot's old address its Cases, and the parts that kept theirs.
    expect(parseTrainersRoute("#/trainers/f2l/practice/first")).toMatchObject({
      id: "f2l",
      set: null,
      group: "first",
    });
    for (const set of F2L_SETS)
      expect(parseTrainersRoute(`#/trainers/${set}/practice`)).toMatchObject({
        id: "f2l",
        set,
        way: "cube",
        group: "cases",
      });
    // One-handed PLL and OLL: PLL's and OLL's drill on the cube with that hand.
    expect(
      parseTrainersRoute("#/trainers/oh-pll-right/practice"),
    ).toMatchObject({ id: "pll", set: "oh-pll-right", way: "cube" });
    expect(handSet("oll", "oh-left")).toBe("oh-oll");
    expect(handOf("oh-pll-right")).toBe("oh-right");
    expect(handOf("pll")).toBe("two");
    expect(tabOf(parseTrainersRoute("#/trainers/xcross/practice").id)).toBe(
      "cross",
    );
    const pair = parseTrainersRoute("#/trainers/pair/practice");
    expect([tabOf(pair.id), stageOf(pair)]).toEqual(["f2l", "track"]);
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
  it("reads the group of views PLL is recognised in or met on the cube in, and nowhere else", () => {
    const group = (hash: string) => parseTrainersRoute(hash).group;
    expect(group("#/trainers/pll/practice/recognise/epll")).toBe("epll");
    expect(group("#/trainers/pll/practice/cube/lights-block")).toBe(
      "lights-block",
    );
    expect(
      parseTrainersRoute("#/trainers/pll/practice/cube/epll"),
    ).toMatchObject({ id: "pll", set: "pll", way: "cube" });
    expect(group("#/trainers/pll/practice/recognise/all")).toBe("all");
    // As written: the screen knows the groups and takes an unknown one for none.
    expect(group("#/trainers/pll/practice/recognise/nonsense")).toBe(
      "nonsense",
    );
    for (const none of [
      "#/trainers/pll/practice",
      "#/trainers/pll/practice/recognise",
      "#/trainers/pll/practice/recognise/",
      "#/trainers/pll/practice/attack/epll",
      "#/trainers/oll/practice/cube/epll",
      "#/trainers/pll/guide",
      "#/trainers/oll/guide/edges",
      "#/trainers/oll/practice/recognise/epll",
      "#/trainers/xcross/practice/recognise/epll",
    ])
      expect(group(none)).toBeNull();
    // The guide names a screen of its lesson there.
    expect(group("#/trainers/pll/guide/edges")).toBe("edges");
    // The way and the set are read as before with a group after them.
    expect(
      parseTrainersRoute("#/trainers/pll/practice/recognise/epll"),
    ).toMatchObject({
      id: "pll",
      mode: "practice",
      set: "pll",
      way: "recognise",
    });
  });
  it("reads what Cross trains, the cross alone or with its pair", () => {
    const part = (hash: string) => parseTrainersRoute(hash).group;
    expect(part("#/trainers/cross/practice/pair")).toBe("pair");
    expect(part("#/trainers/cross/practice/cross")).toBe("cross");
    expect(part("#/trainers/cross/practice")).toBeNull();
    expect(part("#/trainers/cross/guide/pair")).toBeNull();
    expect(part("#/trainers/xcross/practice/pair")).toBeNull();
    expect(part("#/trainers")).toBeNull();
    expect(parseTrainersRoute("#/trainers/cross/practice/pair")).toMatchObject({
      id: "cross",
      mode: "practice",
      set: null,
      way: null,
    });
  });
  it("names the set drilled on the cube, and nothing for a quiz or a guide", () => {
    expect(cubeSetOf("#/trainers/pll/practice/cube")).toBe("pll");
    expect(cubeSetOf("#/trainers/pll/practice/recognise")).toBeNull();
    expect(cubeSetOf("#/trainers/oh-oll/practice")).toBe("oh-oll");
    expect(cubeSetOf("#/trainers/f2l-left/practice")).toBe("f2l-left");
    expect(cubeSetOf("#/trainers/coll/guide")).toBeNull();
    expect(cubeSetOf("#/trainers/cross/practice")).toBeNull();
  });
  it("records a trainer only once opened", () => {
    for (const menu of ["#/trainers", "#/trainers/"])
      expect(activityScreen(menu, null).section).toBe("other");
    for (const bare of [
      "#/trainers/cross/practice",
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

  it("takes the PLL prediction as PLL's own way, never OLL's", () => {
    expect(parseTrainersRoute("#/trainers/pll/practice/predict")).toEqual({
      id: "pll",
      mode: "practice",
      set: "pll",
      way: "predict",
      group: null,
    });
    expect(
      parseTrainersRoute("#/trainers/oll/practice/predict").way,
    ).toBeNull();
    expect(cubeSetOf("#/trainers/pll/practice/predict")).toBeNull();
    expect(activityScreen("#/trainers/pll/practice/predict", null)).toEqual({
      section: "pll",
      event: "333",
    });
  });

  it("takes the time attack as a way of its own, PLL's and OLL's", () => {
    expect(parseTrainersRoute("#/trainers/pll/practice/attack")).toEqual({
      id: "pll",
      mode: "practice",
      set: "pll",
      way: "attack",
      group: null,
    });
    expect(parseTrainersRoute("#/trainers/oll/practice/attack").way).toBe(
      "attack",
    );
    expect(activityScreen("#/trainers/oll/practice/attack", null)).toEqual({
      section: "oll",
      event: "333",
    });
    expect(cubeSetOf("#/trainers/pll/practice/attack")).toBeNull();
    // Its practice counts as PLL's, not as a drill.
    expect(activityScreen("#/trainers/pll/practice/attack", null)).toEqual({
      section: "pll",
      event: "333",
    });
  });
});
