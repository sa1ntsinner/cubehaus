import type { TrainerAttempt } from "@cubehaus/storage";
import { describe, expect, it } from "vitest";
import {
  type DrillWalk,
  pickOther,
  sessionSummary,
  walkBack,
  walkForward,
  walkPush,
} from "./drill-session";
import { drillsOn } from "./goals/count";

const attempt = (over: Partial<TrainerAttempt>): TrainerAttempt => ({
  id: Math.random().toString(36),
  setId: "oll",
  caseId: "oll-1",
  mode: "scramble",
  auf: 0,
  scramble: "R U R'",
  recogMs: null,
  execMs: 2000,
  missed: false,
  grade: "good",
  at: 1_000,
  ...over,
});

describe("pickOther", () => {
  it("never gives the scramble shown last for a case", () => {
    const list = ["a", "b", "c"];
    for (let i = 0; i < 300; i++) {
      const value = (i % 97) / 97;
      expect(pickOther(list, "b", () => value)).not.toBe("b");
    }
  });
  it("reaches every other scramble", () => {
    const list = ["a", "b", "c", "d"];
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++)
      seen.add(pickOther(list, "a", () => i / 40) ?? "");
    expect([...seen].sort()).toEqual(["b", "c", "d"]);
  });
  it("gives the only scramble a case has, and any one with no last", () => {
    expect(pickOther(["a"], "a", () => 0.5)).toBe("a");
    expect(pickOther(["a", "b"], null, () => 0.99)).toBe("b");
    expect(pickOther([], null, () => 0)).toBeUndefined();
  });
});

describe("drillsOn", () => {
  const day = new Date(2026, 11, 8).setHours(0, 0, 0, 0);
  const next = new Date(2026, 11, 9).setHours(0, 0, 0, 0);
  const rows = [
    attempt({ at: day + 10, setId: "oll" }),
    attempt({ at: day + 20, setId: "oll", missed: true, grade: "again" }),
    attempt({ at: day + 30, setId: "oll", mode: "picture" }),
    attempt({ at: day - 1, setId: "oll" }),
    attempt({ at: next, setId: "oll" }),
    attempt({ at: day + 40, setId: "pll" }),
    attempt({ at: day + 50, setId: "tr-oll", mode: "picture" }),
  ];
  it("counts a set's attempts set up from a scramble, within the day", () => {
    expect(drillsOn(rows, "oll", day, next)).toEqual({
      attempts: 2,
      clean: 1,
    });
  });
  it("never counts a missed attempt as a success", () => {
    const missed = [
      attempt({ at: day + 1, missed: true, grade: "again" }),
      attempt({ at: day + 2, missed: true, grade: "again" }),
    ];
    expect(drillsOn(missed, "oll", day, next)).toEqual({
      attempts: 2,
      clean: 0,
    });
  });
  it("leaves out the recognition trainer's answers", () => {
    expect(drillsOn(rows, "tr-oll", day, next).attempts).toBe(0);
  });
});

describe("sessionSummary", () => {
  it("is empty with nothing drilled", () => {
    expect(sessionSummary([])).toEqual({
      count: 0,
      mean: null,
      slowest: [],
    });
  });
  it("gives the mean of the clean ones and the slowest cases, missed first", () => {
    const summary = sessionSummary([
      { caseId: "a", execMs: 1000, missed: false },
      { caseId: "b", execMs: 3000, missed: false },
      { caseId: "c", execMs: 900, missed: true },
      { caseId: "d", execMs: 2000, missed: false },
      { caseId: "b", execMs: 2500, missed: false },
      { caseId: "e", execMs: 1500, missed: false },
    ]);
    expect(summary.count).toBe(6);
    expect(summary.mean).toBe((1000 + 3000 + 2000 + 2500 + 1500) / 5);
    expect(summary.slowest).toEqual(["c", "b", "d"]);
  });
  it("judges a case by its slowest attempt and lists it once", () => {
    const summary = sessionSummary([
      { caseId: "a", execMs: 4000, missed: false },
      { caseId: "a", execMs: 1000, missed: false },
      { caseId: "b", execMs: 2000, missed: false },
    ]);
    expect(summary.slowest).toEqual(["a", "b"]);
  });
});

describe("the scramble walk", () => {
  const empty: DrillWalk<string> = { items: [], at: -1 };
  it("goes back and forward through what was shown, and draws anew at the end", () => {
    let walk = walkPush(walkPush(walkPush(empty, "a"), "b"), "c");
    expect(walk.items[walk.at]).toBe("c");
    walk = walkBack(walk) ?? walk;
    expect(walk.items[walk.at]).toBe("b");
    walk = walkBack(walk) ?? walk;
    expect(walk.items[walk.at]).toBe("a");
    expect(walkBack(walk)).toBeNull();
    walk = walkForward(walk) ?? walk;
    expect(walk.items[walk.at]).toBe("b");
    walk = walkForward(walk) ?? walk;
    expect(walkForward(walk)).toBeNull();
  });
  it("keeps twenty and drops what was ahead when a new one is drawn", () => {
    let walk = empty;
    for (let i = 0; i < 25; i++) walk = walkPush(walk, String(i));
    expect(walk.items).toHaveLength(20);
    expect(walk.items[0]).toBe("5");
    walk = walkBack(walkBack(walk) ?? walk) ?? walk;
    walk = walkPush(walk, "new");
    expect(walk.items.at(-1)).toBe("new");
    expect(walk.at).toBe(walk.items.length - 1);
    expect(walk.items).not.toContain("24");
  });
});
