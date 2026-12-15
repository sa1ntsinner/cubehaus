import { describe, expect, test } from "vitest";
import {
  attemptKeys,
  doneOf,
  drillsOn,
  type GoalSource,
  type TrainerRow,
  tallies,
} from "./count";
import {
  type DaySnapshot,
  deriveDay,
  parseDay,
  settleDay,
  shareOf,
  stateOf,
  streakOf,
} from "./days";
import {
  addDays,
  dayRange,
  type Goal,
  onDay,
  parsePlan,
  planText,
  weekdayOf,
} from "./model";
import { starterGoals, workOf } from "./plan";

const goalKey = (goal: Goal) =>
  goal.kind === "drill"
    ? `drill:${goal.set}`
    : goal.bound === "max"
      ? `${goal.kind}:max`
      : goal.kind;

// 2026-12-08 is a Tuesday. Times are local, so the rules hold in any zone the tests run in.
const at = (day: string, hour: number, minute = 0) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, hour, minute).getTime();
};
const goal = (over: Partial<Goal> & Pick<Goal, "kind">): Goal => ({
  id: over.kind,
  target: 10,
  days: 127,
  createdAt: at("2026-12-01", 9),
  ...over,
});
const row = (
  over: Partial<TrainerRow> & Pick<TrainerRow, "setId">,
): TrainerRow => ({
  caseId: "seven",
  mode: "scramble",
  missed: false,
  grade: "good",
  at: at("2026-12-08", 10),
  ...over,
});
const empty: GoalSource = { solves: [], attempts: [], cases: [], active: [] };

describe("what each kind counts", () => {
  test("solves: every timed solve, a DNF too, by puzzle and in all", () => {
    const day = tallies({
      ...empty,
      solves: [
        { at: at("2026-12-08", 9), event: "333" },
        { at: at("2026-12-08", 10), event: "333" },
        { at: at("2026-12-08", 11), event: "444" },
      ],
    }).get("2026-12-08");
    expect(doneOf(goal({ kind: "solves" }), day)).toBe(3);
    expect(doneOf(goal({ kind: "solves", event: "333" }), day)).toBe(2);
    expect(doneOf(goal({ kind: "solves", event: "222" }), day)).toBe(0);
  });

  test("cross: a round counts when the cross was made, the pair asked for or not", () => {
    expect(attemptKeys(row({ setId: "tr-cross" }))).toEqual(["cross"]);
    expect(
      attemptKeys(row({ setId: "tr-cross", missed: true, grade: "again" })),
    ).toEqual([]);
    expect(
      attemptKeys(
        row({ setId: "tr-cross", caseId: "pair-seven", grade: "hard" }),
      ),
    ).toEqual(["cross"]);
  });

  test("cross + pair: only a round of the pair mode with both made", () => {
    expect(
      attemptKeys(
        row({ setId: "tr-cross", caseId: "pair-seven", grade: "good" }),
      ),
    ).toEqual(["cross", "cross-pair"]);
    // `good` without the pair asked for is the cross alone.
    expect(attemptKeys(row({ setId: "tr-cross", grade: "good" }))).toEqual([
      "cross",
    ]);
  });

  test("x-cross, recognition: right answers only", () => {
    expect(attemptKeys(row({ setId: "tr-xcross" }))).toEqual(["xcross"]);
    expect(attemptKeys(row({ setId: "tr-xcross", missed: true }))).toEqual([]);
    expect(attemptKeys(row({ setId: "tr-pll" }))).toEqual(["look-pll"]);
    expect(attemptKeys(row({ setId: "tr-oll", missed: true }))).toEqual([]);
    expect(attemptKeys(row({ setId: "tr-oll" }))).toEqual(["look-oll"]);
  });

  test("first pair: the place and the way it faces right, not the place alone", () => {
    expect(attemptKeys(row({ setId: "tr-pair", grade: "good" }))).toEqual([
      "pair",
    ]);
    expect(attemptKeys(row({ setId: "tr-pair", grade: "hard" }))).toEqual([]);
  });

  test("slow turning: every saved run", () => {
    expect(attemptKeys(row({ setId: "tr-slow", missed: true }))).toEqual([
      "slow",
    ]);
  });

  test("drills: attempts on the real cube not marked missed, set by set", () => {
    const attempts = [
      row({ setId: "pll", caseId: "Aa" }),
      row({ setId: "pll", caseId: "Ab", missed: true, grade: "again" }),
      // Shown as a picture: not solved on the cube.
      row({ setId: "pll", caseId: "Ga", mode: "picture" }),
      // A recognition answer is not a drill.
      row({ setId: "tr-pll", caseId: "Gb" }),
      row({ setId: "coll", caseId: "H1" }),
      row({ setId: "f2l-left", caseId: "f2l-left-1" }),
    ];
    const day = tallies({ ...empty, attempts }).get("2026-12-08");
    expect(doneOf(goal({ kind: "drill", set: "pll" }), day)).toBe(1);
    expect(doneOf(goal({ kind: "drill", set: "coll" }), day)).toBe(1);
    expect(doneOf(goal({ kind: "drill", set: "f2l-left" }), day)).toBe(1);
    expect(doneOf(goal({ kind: "drill", set: "oll" }), day)).toBe(0);
    const [from, to] = dayRange("2026-12-08");
    expect(drillsOn(attempts, "pll", from, to)).toEqual({
      attempts: 2,
      clean: 1,
    });
    expect(drillsOn(attempts, "pll", to, to + 1)).toEqual({
      attempts: 0,
      clean: 0,
    });
  });

  test("new cases and active minutes", () => {
    const day = tallies({
      ...empty,
      cases: [{ setId: "pll", at: at("2026-12-08", 8) }],
      active: [
        { day: "2026-12-08", ms: 29 * 60_000 + 59_000 },
        { day: "2026-12-07", ms: 5 * 60_000 },
      ],
    });
    expect(doneOf(goal({ kind: "cases" }), day.get("2026-12-08"))).toBe(1);
    expect(doneOf(goal({ kind: "minutes" }), day.get("2026-12-08"))).toBe(29);
    expect(doneOf(goal({ kind: "minutes" }), day.get("2026-12-07"))).toBe(5);
  });
});

describe("the day", () => {
  test("is local midnight to midnight", () => {
    const counts = tallies({
      ...empty,
      solves: [
        { at: at("2026-12-07", 23, 59), event: "333" },
        { at: at("2026-12-08", 0, 0), event: "333" },
        { at: at("2026-12-08", 23, 59), event: "333" },
        { at: at("2026-12-09", 0, 0), event: "333" },
      ],
    });
    expect(doneOf(goal({ kind: "solves" }), counts.get("2026-12-08"))).toBe(2);
    const [from, to] = dayRange("2026-12-08");
    expect(from).toBe(at("2026-12-08", 0));
    expect(to).toBe(at("2026-12-09", 0));
  });

  test("weekdays: a goal is asked for on its days, from the day it was made", () => {
    expect(weekdayOf("2026-12-07")).toBe(0);
    expect(weekdayOf("2026-12-13")).toBe(6);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    const weekdays = goal({ kind: "solves", days: 0b0011111 });
    expect(onDay(weekdays, "2026-12-08")).toBe(true);
    expect(onDay(weekdays, "2026-12-12")).toBe(false);
    // Made at 21:00, it already counts the morning's work.
    const late = goal({ kind: "solves", createdAt: at("2026-12-08", 21) });
    expect(onDay(late, "2026-12-08")).toBe(true);
    expect(onDay(late, "2026-12-07")).toBe(false);
    expect(onDay({ ...late, paused: true }, "2026-12-08")).toBe(false);
  });

  test("a weekday nothing is asked for is a rest day", () => {
    const weekdays = goal({ kind: "solves", days: 0b0011111 });
    expect(stateOf(deriveDay([weekdays], "2026-12-12", undefined))).toBe(
      "rest",
    );
  });

  test("minutes are left out of the day while the record is off", () => {
    const day = deriveDay(
      [goal({ kind: "minutes" }), goal({ kind: "solves" })],
      "2026-12-08",
      new Map([["solves:*", 12]]),
      false,
    );
    expect(day.goals.map((g) => g.kind)).toEqual(["solves"]);
    expect(stateOf(day)).toBe("done");
  });

  test("share and state", () => {
    const day: DaySnapshot = {
      goals: [
        { id: "a", kind: "solves", target: 100, done: 150 },
        { id: "b", kind: "cross", target: 20, done: 10 },
      ],
    };
    expect(shareOf(day)).toBe(0.75);
    expect(stateOf(day)).toBe("part");
    expect(stateOf({ goals: day.goals.map((g) => ({ ...g, done: 0 })) })).toBe(
      "none",
    );
  });
});

describe("history", () => {
  const plan = [goal({ kind: "solves", target: 100 })];
  test("a target changed later does not rewrite a past day", () => {
    const stored: DaySnapshot = {
      goals: [{ id: "solves", kind: "solves", target: 100, done: 100 }],
    };
    const raised = [{ ...plan[0], target: 200 } as Goal];
    const derived = deriveDay(
      raised,
      "2026-12-07",
      new Map([["solves:*", 100]]),
    );
    const past = settleDay(stored, derived, true);
    expect(past.goals[0]?.target).toBe(100);
    expect(stateOf(past)).toBe("done");
    // Today follows the plan.
    expect(settleDay(stored, derived, false).goals[0]?.target).toBe(200);
  });

  test("a past day only grows: late synced work counts, a deleted solve takes nothing back", () => {
    const stored: DaySnapshot = {
      goals: [{ id: "solves", kind: "solves", target: 100, done: 80 }],
    };
    const more = deriveDay(plan, "2026-12-07", new Map([["solves:*", 95]]));
    expect(settleDay(stored, more, true).goals[0]?.done).toBe(95);
    const fewer = deriveDay(plan, "2026-12-07", new Map([["solves:*", 10]]));
    expect(settleDay(stored, fewer, true).goals[0]?.done).toBe(80);
  });

  test("a goal deleted since stays in the days it was part of", () => {
    const stored: DaySnapshot = {
      goals: [{ id: "old", kind: "cross", target: 20, done: 20 }],
    };
    const now = deriveDay(plan, "2026-12-07", undefined);
    expect(settleDay(stored, now, true).goals.map((g) => g.id)).toEqual([
      "old",
    ]);
  });

  test("today keeps its rest mark", () => {
    const derived = deriveDay(plan, "2026-12-08", undefined);
    expect(settleDay({ goals: [], rest: true }, derived, false).rest).toBe(
      true,
    );
  });

  test("the record reads back what it wrote, and nothing it cannot read", () => {
    const day: DaySnapshot = {
      goals: [{ id: "a", kind: "drill", set: "pll", target: 50, done: 3 }],
      rest: true,
    };
    expect(parseDay(JSON.stringify(day))).toEqual(day);
    expect(parseDay("{")).toBeNull();
    expect(
      parseDay('{"goals":[{"id":"x","kind":"solves","target":0,"done":1}]}'),
    ).toEqual({ goals: [] });
  });
});

describe("days kept in a row", () => {
  const done: DaySnapshot = {
    goals: [{ id: "a", kind: "solves", target: 10, done: 10 }],
  };
  const part: DaySnapshot = {
    goals: [{ id: "a", kind: "solves", target: 10, done: 4 }],
  };
  const rest: DaySnapshot = { goals: [], rest: true };
  const days = (list: Record<string, DaySnapshot>) =>
    new Map(Object.entries(list));

  test("counts back from today; a rest day does not break it", () => {
    expect(
      streakOf(
        days({
          "2026-12-04": done,
          "2026-12-05": rest,
          "2026-12-06": { goals: [] },
          "2026-12-07": done,
          "2026-12-08": done,
        }),
        "2026-12-08",
      ),
    ).toEqual({ current: 3, best: 3 });
  });

  test("today not kept yet breaks nothing; a missed day does", () => {
    expect(
      streakOf(
        days({
          "2026-12-03": done,
          "2026-12-04": done,
          "2026-12-05": done,
          "2026-12-06": part,
          "2026-12-07": done,
          "2026-12-08": part,
        }),
        "2026-12-08",
      ),
    ).toEqual({ current: 1, best: 3 });
  });

  test("a day with no record is not kept", () => {
    expect(
      streakOf(days({ "2026-12-06": done, "2026-12-08": done }), "2026-12-08"),
    ).toEqual({ current: 1, best: 1 });
    expect(streakOf(new Map(), "2026-12-08")).toEqual({ current: 0, best: 0 });
  });
});

describe("the plan", () => {
  test("reads back what it wrote, and drops what it cannot read", () => {
    const goals: Goal[] = [
      goal({ kind: "solves", event: "333", target: 100 }),
      goal({ kind: "drill", id: "d", set: "coll", days: 31, paused: true }),
    ];
    expect(parsePlan(planText(goals))).toEqual(goals);
    expect(parsePlan(null)).toEqual([]);
    expect(parsePlan("[")).toEqual([]);
    expect(
      parsePlan(
        JSON.stringify({
          goals: [
            { id: "a", kind: "nope", target: 1, days: 127, createdAt: 0 },
            { id: "b", kind: "drill", target: 1, days: 127, createdAt: 0 },
            { id: "c", kind: "slow", target: 0, days: 127, createdAt: 0 },
            { id: "d", kind: "slow", target: 50000, days: 0, createdAt: 0 },
            { id: "d", kind: "cross", target: 5, days: 127, createdAt: 0 },
          ],
        }),
      ),
    ).toEqual([
      { id: "d", kind: "slow", target: 9999, days: 127, createdAt: 0 },
    ]);
  });
});

describe("the cross plan's length", () => {
  const cross = (scramble: string, hour = 10) =>
    row({ setId: "tr-cross", scramble, at: at("2026-12-08", hour) });

  test("the day's share of plans no longer than the shortest + 1, in whole percent", () => {
    const day = tallies({
      ...empty,
      attempts: [
        cross("R U F // 7 // 8 // 15 // 8"),
        cross("R U F // 6 // 7 // 15 // 9"),
        cross("R U F // 5 // 6 // 15 // 5"),
        // No length given: not in the share.
        cross("R U F // 7 // 8 // 15"),
      ],
    }).get("2026-12-08");
    expect(doneOf({ kind: "cross-plan" }, day)).toBe(66);
    // The attempts still count for the cross goal.
    expect(doneOf({ kind: "cross" }, day)).toBe(4);
    expect(
      doneOf({ kind: "cross-plan" }, tallies(empty).get("2026-12-08")),
    ).toBe(0);
  });

  test("a target over 100 % is read as 100", () => {
    expect(
      parsePlan(
        JSON.stringify({
          goals: [
            {
              id: "p",
              kind: "cross-plan",
              target: 140,
              days: 127,
              createdAt: 0,
            },
          ],
        }),
      ),
    ).toEqual([
      { id: "p", kind: "cross-plan", target: 100, days: 127, createdAt: 0 },
    ]);
  });
});

describe("competition runs", () => {
  test("a day's finished runs are what the goal counts", () => {
    const tally = tallies({
      ...empty,
      competition: [
        { day: "2026-12-08", count: 1 },
        { day: "2026-12-07", count: 2 },
      ],
    });
    expect(doneOf({ kind: "competition" }, tally.get("2026-12-08"))).toBe(1);
    expect(doneOf({ kind: "competition" }, tally.get("2026-12-07"))).toBe(2);
  });
});

describe("the targeted day", () => {
  const MON = 1;
  const SUN = 64;
  test("holds the day of targeted work, each kind once, with its weekdays", () => {
    const made = starterGoals("targeted", 1000);
    expect(made.map((each) => [goalKey(each), each.target, each.days])).toEqual(
      [
        ["cross", 20, 127],
        ["cross-plan", 80, 127],
        ["cross-pair", 10, 127],
        ["slow", 20, 127],
        ["look-pll", 150, MON | 4 | 16 | SUN],
        ["look-oll", 150, 2 | 8 | 32],
        ["drill:f2l", 30, 127],
        ["inspection", 8, 127],
        ["solves:max", 100, 127],
        ["competition", 5, SUN],
      ],
    );
    const ceiling = made.find((each) => each.bound === "max");
    expect(ceiling).toMatchObject({ night: true });
    expect(ceiling?.ao12Ms).toBeUndefined();
    expect(new Set(made.map((each) => each.id)).size).toBe(made.length);
    // As stored and read back: ordinary goals.
    expect(parsePlan(planText(made))).toEqual(made);
  });

  test("its goals lead into their work", () => {
    expect(workOf({ kind: "cross-plan" }).route).toBe(
      "#/trainers/cross/practice",
    );
    expect(workOf({ kind: "competition" }).route).toBe("#/competition");
  });
});
