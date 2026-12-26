import { describe, expect, test } from "vitest";
import { doneOf, tallies } from "./count";
import { deriveDay } from "./days";
import {
  type Goal,
  inMinutes,
  parsePlan,
  planText,
  sameWork,
  takesMinutes,
  tallyKey,
  unitsText,
  withUnits,
} from "./model";
import { goalName } from "./plan";
import { todayWords } from "./words";

const goal = (fields: Partial<Goal> & Pick<Goal, "id" | "kind">): Goal => ({
  target: 30,
  days: 127,
  createdAt: 0,
  ...fields,
});

describe("goals in their work's minutes", () => {
  const slow = goal({ id: "a", kind: "slow", unit: "minutes" });
  const cube = goal({ id: "b", kind: "solves", event: "333", unit: "minutes" });
  const count = goal({ id: "c", kind: "slow", target: 20 });

  test("only a minimum of a kind with a screen of its own takes minutes", () => {
    for (const kind of [
      "solves",
      "cross",
      "xcross",
      "pair",
      "slow",
      "look-pll",
      "look-oll",
    ] as const)
      expect(takesMinutes({ kind }), kind).toBe(true);
    for (const kind of [
      "cross-pair",
      "drill",
      "cases",
      "minutes",
      "inspection",
      "cross-plan",
      "competition",
    ] as const)
      expect(takesMinutes({ kind }), kind).toBe(false);
    expect(takesMinutes({ kind: "solves", bound: "max" })).toBe(false);
  });

  test("the unit is kept apart from the plan and put back by id", () => {
    const plan = [slow, cube, count];
    expect(planText(plan)).not.toContain("unit");
    const units = unitsText(plan);
    expect(JSON.parse(units)).toEqual({ a: "minutes", b: "minutes" });
    expect(withUnits(parsePlan(planText(plan)), units)).toEqual(plan);
    // A unit a goal cannot take, or one not understood, is left out.
    const drill = goal({ id: "d", kind: "drill", set: "pll" });
    expect(withUnits([drill, count], '{"d":"minutes","c":"hours"}')).toEqual([
      drill,
      count,
    ]);
    expect(withUnits([count], "not json")).toEqual([count]);
  });

  test("a version that knows no units saves the plan and the units survive", () => {
    const units = unitsText([slow, count]);
    // As a version from before writes the plan: field by field, only what it knows.
    const old = JSON.parse(planText([slow, count])) as { goals: Goal[] };
    old.goals = old.goals.map(({ id, kind, target, days, createdAt }) => ({
      id,
      kind,
      target: target + 5,
      days,
      createdAt,
    }));
    const read = withUnits(parsePlan(JSON.stringify(old)), units);
    expect(read.map((each) => each.unit)).toEqual(["minutes", undefined]);
    expect(read[0]?.target).toBe(35);
  });

  test("counts its screen's active minutes, the timer's by puzzle, apart from its count", () => {
    const counts = tallies({
      solves: [{ at: new Date(2026, 11, 15, 10).getTime(), event: "333" }],
      attempts: [],
      cases: [],
      active: [{ day: "2026-12-15", ms: 50 * 60_000 }],
      screens: [
        { day: "2026-12-15", section: "slow", event: "333", ms: 12.5 * 60_000 },
        { day: "2026-12-15", section: "timer", event: "333", ms: 20 * 60_000 },
        { day: "2026-12-15", section: "timer", event: "222", ms: 9 * 60_000 },
        { day: "2026-12-15", section: "drill", event: "333", ms: 8 * 60_000 },
      ],
    }).get("2026-12-15");
    expect(doneOf(slow, counts)).toBe(12);
    expect(doneOf(cube, counts)).toBe(20);
    expect(doneOf({ ...cube, event: undefined }, counts)).toBe(29);
    // The same work counted, not timed: slow runs, of which there were none.
    expect(doneOf(count, counts)).toBe(0);
    expect(doneOf(goal({ id: "m", kind: "minutes" }), counts)).toBe(50);
    expect(tallyKey(slow)).not.toBe(tallyKey(count));
    expect(sameWork(slow, count)).toBe(false);
  });

  test("a day keeps the unit, and asks for no minutes while the record is off", () => {
    const day = "2026-12-15";
    const on = deriveDay([slow, count], day, new Map(), true);
    expect(on.goals.map((each) => each.unit)).toEqual(["minutes", undefined]);
    const off = deriveDay([slow, count], day, new Map(), false);
    expect(off.goals.map((each) => each.id)).toEqual(["c"]);
    expect(inMinutes(slow)).toBe(true);
    expect(inMinutes(count)).toBe(false);
  });

  test("keeps its work's plain name; only beside a count of the same work is it named by its time", () => {
    const { en, ru } = todayWords;
    expect(goalName(slow, en, "en")).toBe("Metronome");
    expect(goalName(slow, ru, "ru")).toBe("Метроном");
    expect(goalName(cube, en, "en")).toBe("3×3");
    expect(goalName({ ...cube, event: undefined }, en, "en")).toBe("Solves");
    // A count of slow runs in the same plan: the minutes one says so.
    expect(goalName(slow, en, "en", [slow, count])).toBe("Metronome time");
    expect(goalName(slow, ru, "ru", [slow, count])).toBe("Метроном: время");
    expect(goalName(count, en, "en", [slow, count])).toBe("Metronome");
    // Parity is a Russian noun: it takes its case after the word before it.
    const parity = goal({ id: "p", kind: "drill", set: "four-parity" });
    expect(goalName(parity, ru, "ru")).toBe("Тренировка паритета 4×4");
    expect(goalName(parity, en, "en")).toBe("4×4 parity practice");
    const solves = goal({ id: "s", kind: "solves", event: "333" });
    expect(goalName(cube, en, "en", [cube, solves])).toBe("3×3 solving time");
    // A ceiling of the same solves is no count beside it.
    expect(goalName(cube, en, "en", [cube, { ...solves, bound: "max" }])).toBe(
      "3×3",
    );
  });
});
