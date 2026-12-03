import { describe, expect, it } from "vitest";
import { madeAt, replayPlan, slotOf } from "./replay";

const moves = (text: string) => text.split(" ");

describe("replayPlan", () => {
  it("spreads the moves evenly over the solve's time", () => {
    const plan = replayPlan(moves("R U R' U'"), [{ from: 0, to: 4 }], 2000);
    expect(plan.starts).toEqual([0, 500, 1000, 1500, 2000]);
    expect(plan.totalMs).toBe(2000);
  });

  it("shows inspection's rotations before the clock starts", () => {
    const plan = replayPlan(
      moves("z2 y R U"),
      [
        { from: 0, to: 2 },
        { from: 2, to: 4 },
      ],
      1000,
    );
    expect(plan.starts).toEqual([-640, -320, 0, 500, 1000]);
    // A rotation in the middle of the solve takes a move's time like any other.
    expect(replayPlan(moves("R y U"), [], 900).starts).toEqual([
      0, 300, 600, 900,
    ]);
  });

  it("gives each timed part its own time, in proportion, ending on the solve's", () => {
    const lines = [
      { from: 0, to: 1 },
      { from: 1, to: 3 },
      { from: 3, to: 5 },
      { from: 5, to: 9 },
    ];
    // Inspection has no time; the second and third lines are one part.
    const plan = replayPlan(moves("x R U F D L B R U"), lines, 4000, [
      null,
      null,
      1000,
      1000,
    ]);
    expect(plan.starts).toEqual([
      -320, 0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000,
    ]);
    const uneven = replayPlan(
      moves("R U F D"),
      [
        { from: 0, to: 1 },
        { from: 1, to: 4 },
      ],
      2000,
      [250, 750],
    );
    expect(uneven.starts).toEqual([0, 500, 1000, 1500, 2000]);
  });

  it("falls back to the even spread when the parts do not cover the moves", () => {
    const plan = replayPlan(
      moves("R U F D"),
      [
        { from: 0, to: 2 },
        { from: 2, to: 4 },
      ],
      2000,
      [1500, null],
    );
    expect(plan.starts).toEqual([0, 500, 1000, 1500, 2000]);
  });

  it("gives an untimed solve a plain pace, and an empty one nothing", () => {
    expect(replayPlan(moves("R U"), [], 0).totalMs).toBe(520);
    expect(replayPlan([], [], 5000).starts).toEqual([5000]);
  });
});

describe("madeAt", () => {
  const plan = replayPlan(moves("z2 R U R'"), [], 3000);
  it("counts the moves begun by a time on the clock", () => {
    expect(madeAt(plan, -400)).toBe(0);
    expect(madeAt(plan, -320)).toBe(0);
    expect(madeAt(plan, -319)).toBe(1);
    expect(madeAt(plan, -1)).toBe(1);
    expect(madeAt(plan, 0)).toBe(1);
    expect(madeAt(plan, 1)).toBe(2);
    expect(madeAt(plan, 999)).toBe(2);
    expect(madeAt(plan, 1000)).toBe(2);
    expect(madeAt(plan, 1001)).toBe(3);
    expect(madeAt(plan, 2999)).toBe(4);
    expect(madeAt(plan, 3000)).toBe(4);
    expect(madeAt(plan, 1e9)).toBe(4);
  });
  it("puts the clock at a move's start when the cube is put at that move", () => {
    for (let made = 0; made <= 4; made++) {
      expect(madeAt(plan, (plan.starts[made] as number) - 0.001)).toBe(made);
      // Where the editor puts the clock for a cube stepped by hand: the same count, so
      // a step forward and a step back show the same time for the same move.
      expect(madeAt(plan, plan.starts[made] as number)).toBe(made);
    }
  });
  it("knows each move's own time", () => {
    expect(slotOf(plan, 0)).toBe(320);
    expect(slotOf(plan, 1)).toBe(1000);
    expect(slotOf(plan, 9)).toBe(0);
  });
});
