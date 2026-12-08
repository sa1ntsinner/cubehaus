import { describe, expect, it } from "vitest";
import {
  callsOn,
  INSPECTION_LIMITS,
  type InspectionLimit,
  inspectionClock,
  isInspectionLimit,
  nextLimit,
} from "./inspection";
import { crossAttempt, inspectionOf, xcrossAttempt } from "./log";

describe("the inspection clock", () => {
  it("counts down whole seconds and holds at zero, over, with a limit", () => {
    expect(inspectionClock("15", 0)).toEqual({ shown: 15, over: false });
    expect(inspectionClock("15", 14_100)).toEqual({ shown: 1, over: false });
    expect(inspectionClock("15", 15_000)).toEqual({ shown: 0, over: true });
    expect(inspectionClock("30", 40_000)).toEqual({ shown: 0, over: true });
    expect(inspectionClock("60", 1_000)).toEqual({ shown: 59, over: false });
  });
  it("counts up with no limit and is never over", () => {
    expect(inspectionClock("0", 0)).toEqual({ shown: 0, over: false });
    expect(inspectionClock("0", 1_999)).toEqual({ shown: 1, over: false });
    expect(inspectionClock("0", 125_000)).toEqual({ shown: 125, over: false });
  });
  it("calls 8 and 12 seconds in the official 15 seconds only", () => {
    expect(callsOn("15")).toBe(true);
    for (const limit of ["30", "60", "0"] as const)
      expect(callsOn(limit)).toBe(false);
  });
  it("steps through every length and round again", () => {
    let limit: InspectionLimit = INSPECTION_LIMITS[0];
    const seen: string[] = [];
    for (let i = 0; i < INSPECTION_LIMITS.length; i++) {
      seen.push(limit);
      limit = nextLimit(limit);
    }
    expect(seen).toEqual(["15", "30", "60", "0"]);
    expect(limit).toBe("15");
    expect(isInspectionLimit("45")).toBe(false);
  });
});

describe("the time spent looking, kept with each attempt", () => {
  for (const limit of INSPECTION_LIMITS) {
    it(`cross, ${limit === "0" ? "no limit" : `${limit} s`}`, () => {
      const row = crossAttempt(
        {
          caseId: "seven",
          scramble: "R U F",
          cross: 7,
          best: 9,
          planMs: 41_234.4,
          execMs: 2_000,
          crossSolved: true,
          pairSolved: null,
          limit,
        },
        1,
      );
      expect(row.recogMs).toBe(41_234);
      expect(inspectionOf(row)).toBe(limit);
      // The fields read before stay where they were.
      expect(row.scramble?.split(" // ").slice(0, 3)).toEqual([
        "R U F",
        "7",
        "9",
      ]);
    });
    it(`x-cross, ${limit === "0" ? "no limit" : `${limit} s`}`, () => {
      const row = xcrossAttempt(
        {
          level: "six",
          scramble: "R U F",
          solution: null,
          best: 6,
          planMs: 70_100,
          solved: true,
          limit,
        },
        1,
      );
      expect(row.recogMs).toBe(70_100);
      expect(inspectionOf(row)).toBe(limit);
      expect(row.scramble?.split(" // ")[2]).toBe("6");
    });
  }
  it("reads rows from before the choice as the official 15 seconds", () => {
    const row = crossAttempt(
      {
        caseId: "seven",
        scramble: "R",
        cross: 1,
        best: 1,
        planMs: 1,
        execMs: 1,
        crossSolved: true,
        pairSolved: null,
        limit: "15",
      },
      1,
    );
    expect(inspectionOf({ ...row, scramble: "R // 1 // 1" })).toBe("15");
  });
});
