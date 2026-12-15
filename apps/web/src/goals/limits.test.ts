import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  adviceFor,
  adviceKey,
  atNight,
  parseShown,
  shownText,
  twoAo12Over,
} from "./advice";
import { doneOf, type GoalSource, inspectionFigures, tallies } from "./count";
import { deriveDay, parseDay, shareOf, stateOf } from "./days";
import {
  DEFAULT_AO12_MS,
  dayRange,
  type Goal,
  parsePlan,
  planText,
  sameWork,
} from "./model";
import { makeGoal } from "./plan";
import { todayStanding } from "./TodayRing";

// Local times, so the rules hold in any zone the tests run in.
const at = (day: string, hour: number, minute = 0) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, hour, minute).getTime();
};
const goal = (over: Partial<Goal> & Pick<Goal, "kind">): Goal => ({
  id: `${over.kind}${over.bound ? "-max" : ""}`,
  target: 10,
  days: 127,
  createdAt: at("2026-12-01", 9),
  ...over,
});
const empty: GoalSource = { solves: [], attempts: [], cases: [], active: [] };
const ceiling = (over: Partial<Goal> = {}) =>
  goal({ kind: "solves", bound: "max", target: 100, ...over });

describe("a ceiling: no more than", () => {
  test("a plan stored before ceilings existed reads as minimums", () => {
    const old = JSON.stringify({
      v: 1,
      goals: [
        { id: "a", kind: "solves", target: 100, days: 127, createdAt: 0 },
      ],
    });
    const [read] = parsePlan(old);
    expect(read?.bound).toBeUndefined();
    expect(read).toEqual({
      id: "a",
      kind: "solves",
      target: 100,
      days: 127,
      createdAt: 0,
    });
  });

  test("reads back with its rules, and drops rules it cannot read", () => {
    const goals = [ceiling({ night: true, ao12Ms: 12_000, event: "333" })];
    expect(parsePlan(planText(goals))).toEqual(goals);
    const odd = parsePlan(
      JSON.stringify({
        goals: [
          // A bound other than max, or on a kind that has none, is a minimum.
          { id: "a", kind: "cross", bound: "max", target: 5, days: 127 },
          { id: "b", kind: "solves", bound: "min", target: 5, days: 127 },
          // Rules belong to a ceiling of solves; a threshold out of range is dropped.
          { id: "c", kind: "solves", night: true, ao12Ms: 9000, target: 5 },
          {
            id: "d",
            kind: "solves",
            bound: "max",
            night: "yes",
            ao12Ms: 50,
            target: 5,
          },
        ],
      }),
    );
    expect(
      odd.map((each) => [each.id, each.bound, each.night, each.ao12Ms]),
    ).toEqual([
      ["a", undefined, undefined, undefined],
      ["b", undefined, undefined, undefined],
      ["c", undefined, undefined, undefined],
      ["d", "max", undefined, undefined],
    ]);
  });

  test("a minimum and a ceiling of the same solves live side by side", () => {
    const most = ceiling();
    const least = goal({ kind: "solves", target: 50 });
    expect(sameWork(most, least)).toBe(false);
    expect(sameWork(most, ceiling({ id: "other" }))).toBe(true);
  });

  test("made from the add row: 100, not after midnight, no ao12 rule", () => {
    const made = makeGoal(
      { kind: "solves", target: 100, bound: "max" },
      at("2026-12-10", 9),
    );
    expect(made).toMatchObject({
      kind: "solves",
      bound: "max",
      target: 100,
      night: true,
    });
    expect(made.ao12Ms).toBeUndefined();
    // Switched on, the rule offers 12.0.
    expect(DEFAULT_AO12_MS).toBe(12_000);
    // A minimum takes none of it.
    const least = makeGoal({ kind: "solves", target: 100 });
    expect(least.bound).toBeUndefined();
    expect(least.night).toBeUndefined();
  });

  test("counts what the solves goal counts, all puzzles or one", () => {
    const day = tallies({
      ...empty,
      solves: [
        { at: at("2026-12-10", 9), event: "333" },
        { at: at("2026-12-10", 10), event: "444" },
      ],
    }).get("2026-12-10");
    expect(doneOf(ceiling(), day)).toBe(2);
    expect(doneOf(ceiling({ event: "444" }), day)).toBe(1);
  });

  test("never a task: under it the day is not held back, over it the day is not kept", () => {
    const least = { id: "a", kind: "cross" as const, target: 20, done: 20 };
    const under = { id: "b", kind: "solves" as const, bound: "max" as const };
    expect(
      stateOf({ goals: [least, { ...under, target: 100, done: 40 }] }),
    ).toBe("done");
    // At the ceiling is still within it.
    expect(
      stateOf({ goals: [least, { ...under, target: 100, done: 100 }] }),
    ).toBe("done");
    expect(
      stateOf({ goals: [least, { ...under, target: 100, done: 101 }] }),
    ).toBe("part");
    // A day with only a ceiling asks for no work: nothing to keep.
    expect(stateOf({ goals: [{ ...under, target: 100, done: 3 }] })).toBe(
      "rest",
    );
    // The share is of the work asked for only.
    expect(
      shareOf({
        goals: [
          { ...least, done: 10 },
          { ...under, target: 100, done: 0 },
        ],
      }),
    ).toBe(0.5);
  });

  test("the day's record keeps which goal was a ceiling", () => {
    const day = deriveDay(
      [ceiling(), goal({ kind: "cross", target: 20 })],
      "2026-12-10",
      new Map([["solves:*", 120]]),
    );
    expect(day.goals[0]).toMatchObject({ bound: "max", done: 120 });
    expect(parseDay(JSON.stringify(day))).toEqual(day);
    expect(
      parseDay(
        '{"goals":[{"id":"x","kind":"solves","bound":"min","target":5,"done":1}]}',
      )?.goals[0]?.bound,
    ).toBeUndefined();
  });

  test("the timer's ring leaves ceilings out; over one, no tick", () => {
    const model = (done: Record<string, number | null>, goals: Goal[]) => ({
      today: "2026-12-10",
      at: at("2026-12-10", 12),
      goals,
      done: new Map(Object.entries(done)),
      figures: new Map(),
      recordOn: true,
      rest: false,
      days: new Map(),
      streak: { current: 0, best: 0 },
    });
    const cross = goal({ kind: "cross", target: 20 });
    expect(
      todayStanding(model({ cross: 10, "solves-max": 0 }, [cross, ceiling()])),
    ).toEqual({ all: 1, reached: 0, share: 0.5, over: false });
    expect(
      todayStanding(
        model({ cross: 20, "solves-max": 130 }, [cross, ceiling()]),
      ),
    ).toEqual({ all: 1, reached: 1, share: 1, over: true });
    expect(todayStanding(model({ "solves-max": 30 }, [ceiling()]))).toEqual({
      all: 0,
      reached: 0,
      share: 0,
      over: false,
    });
  });
});

describe("inspection: no shorter than N s", () => {
  test("the day's median and the share of solves that kept it", () => {
    expect(inspectionFigures([9000, 7000, 8000, 8500], 8)).toEqual({
      count: 4,
      medianMs: 8250,
      share: 0.75,
    });
    // 7.99 is short of 8; 8.00 keeps it.
    expect(inspectionFigures([7990, 8000, 12_000], 8)).toEqual({
      count: 3,
      medianMs: 8000,
      share: 2 / 3,
    });
    expect(inspectionFigures([], 8)).toEqual({
      count: 0,
      medianMs: null,
      share: null,
    });
  });

  test("solves with no inspection kept (off, imported, old) are left out", () => {
    const day = tallies({
      ...empty,
      solves: [
        { at: at("2026-12-10", 9), event: "333", inspectionMs: 9100 },
        { at: at("2026-12-10", 9, 5), event: "333", inspectionMs: null },
        { at: at("2026-12-10", 9, 6), event: "333" },
        { at: at("2026-12-10", 9, 7), event: "333", inspectionMs: 7200 },
        { at: at("2026-12-10", 9, 8), event: "333", inspectionMs: 8300 },
      ],
    }).get("2026-12-10");
    // The median of 7.2, 8.3, 9.1 is 8.3: whole seconds reached, 8.
    expect(doneOf(goal({ kind: "inspection", target: 8 }), day)).toBe(8);
    expect(doneOf(goal({ kind: "inspection", target: 8 }), undefined)).toBe(0);
    // Every solve still counts as a solve.
    expect(doneOf(goal({ kind: "solves" }), day)).toBe(5);
  });

  test("reached when the median is at least N; the ring fills by the median", () => {
    const day = tallies({
      ...empty,
      solves: [7000, 7500, 7900].map((ms, index) => ({
        at: at("2026-12-10", 9, index),
        event: "333",
        inspectionMs: ms,
      })),
    }).get("2026-12-10");
    const snapshot = deriveDay(
      [goal({ kind: "inspection", target: 8 })],
      "2026-12-10",
      day,
    );
    expect(snapshot.goals[0]).toMatchObject({ target: 8, done: 7 });
    expect(stateOf(snapshot)).toBe("part");
  });

  test("with inspection off and nothing measured, the goal is left out of the day", () => {
    const plan = [
      goal({ kind: "inspection", target: 8 }),
      goal({ kind: "solves", target: 5 }),
    ];
    const tally = new Map([["solves:*", 6]]);
    expect(
      deriveDay(plan, "2026-12-10", tally, true, false).goals.map(
        (each) => each.kind,
      ),
    ).toEqual(["solves"]);
    expect(
      deriveDay(plan, "2026-12-10", tally, true, true).goals.map(
        (each) => each.kind,
      ),
    ).toEqual(["inspection", "solves"]);
  });

  test("one inspection goal in a plan", () => {
    expect(
      sameWork(
        goal({ kind: "inspection", target: 8 }),
        goal({ kind: "inspection", target: 10 }),
      ),
    ).toBe(true);
  });
});

describe("advice on the timer", () => {
  const today = "2026-12-10";
  const solve = (hour: number, event = "333") => ({
    at: at(today, hour),
    event,
  });
  const none = new Set<never>();
  const base = {
    today,
    rows: [],
    sessionEvent: "333",
    shown: none,
  };

  test("the ceiling: reached at the target, said once a day", () => {
    const goals = [ceiling({ target: 100 })];
    const done = (n: number) => new Map([["solves-max", n]]);
    expect(
      adviceFor({ ...base, goals, done: done(99), solve: solve(15) }),
    ).toBeNull();
    expect(
      adviceFor({ ...base, goals, done: done(100), solve: solve(15) })?.kind,
    ).toBe("ceiling");
    expect(
      adviceFor({
        ...base,
        goals,
        done: done(130),
        solve: solve(15),
        shown: new Set(["ceiling"]),
      }),
    ).toBeNull();
    // A ceiling of one puzzle is not said for another puzzle's solve.
    const cube = [ceiling({ event: "444" })];
    expect(
      adviceFor({ ...base, goals: cube, done: done(200), solve: solve(15) }),
    ).toBeNull();
    // Paused, or not asked today: nothing.
    expect(
      adviceFor({
        ...base,
        goals: [ceiling({ paused: true })],
        done: done(200),
        solve: solve(15),
      }),
    ).toBeNull();
  });

  test("after midnight: from 00:00 to 05:00 local time", () => {
    const goals = [ceiling({ night: true })];
    const done = new Map([["solves-max", 3]]);
    const kind = (hour: number, minute = 0) =>
      adviceFor({
        ...base,
        goals,
        done,
        solve: { at: at(today, hour, minute), event: "333" },
      })?.kind ?? null;
    expect(kind(0, 0)).toBe("night");
    expect(kind(4, 59)).toBe("night");
    expect(kind(5, 0)).toBeNull();
    expect(kind(23, 59)).toBeNull();
    expect(
      adviceFor({
        ...base,
        goals: [ceiling()],
        done,
        solve: solve(1),
      }),
    ).toBeNull();
    expect(
      adviceFor({
        ...base,
        goals,
        done,
        solve: solve(1),
        shown: new Set(["night"]),
      }),
    ).toBeNull();
  });

  describe("across a change of the clocks", () => {
    let zone: string | undefined;
    beforeEach(() => {
      zone = process.env.TZ;
      process.env.TZ = "Europe/Berlin";
    });
    afterEach(() => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    });
    test("the night is read on the wall clock, not counted in hours", () => {
      // 2027-03-28: 02:00 becomes 03:00. 03:30 is 2.5 hours after midnight: night.
      expect(atNight(Date.parse("2027-03-28T00:30:00Z"))).toBe(true); // 01:30
      expect(atNight(Date.parse("2027-03-28T01:30:00Z"))).toBe(true); // 03:30
      expect(atNight(Date.parse("2027-03-28T02:59:00Z"))).toBe(true); // 04:59
      expect(atNight(Date.parse("2027-03-28T03:00:00Z"))).toBe(false); // 05:00
      // 2026-10-25: 03:00 becomes 02:00 again; 04:30 is 5.5 hours after midnight.
      expect(atNight(Date.parse("2026-10-25T03:30:00Z"))).toBe(true); // 04:30
      expect(atNight(Date.parse("2026-10-25T04:00:00Z"))).toBe(false); // 05:00
      expect(atNight(Date.parse("2026-10-24T22:00:00Z"))).toBe(true); // 00:00
      expect(atNight(Date.parse("2026-10-24T21:59:00Z"))).toBe(false); // 23:59
    });
  });

  // Rows newest first, as the timer holds them; `ao12` as the app computed it for each.
  const rows = (ao12s: number[], from = at(today, 18)) =>
    ao12s.map((ao12, index) => ({ at: from - index * 60_000, ao12 }));
  const fill = (newest: number, older: number, n = 24) =>
    Array.from({ length: n }, (_, index) => (index < 12 ? newest : older));

  test("two ao12 in a row: the newest twelve and the twelve before, both over", () => {
    const from = dayRange(today)[0];
    expect(twoAo12Over(rows(fill(12_300, 12_100)), from, 12_000)).toBe(true);
    // One of the two at the threshold or under: not yet.
    expect(twoAo12Over(rows(fill(12_300, 12_000)), from, 12_000)).toBe(false);
    expect(twoAo12Over(rows(fill(11_900, 12_500)), from, 12_000)).toBe(false);
    // Shown to hundredths, 12.004 is 12.00: not over.
    expect(twoAo12Over(rows(fill(12_004, 12_400)), from, 12_000)).toBe(false);
    expect(twoAo12Over(rows(fill(12_006, 12_400)), from, 12_000)).toBe(true);
    // A DNF average is over any threshold; too few solves for an ao12 is not.
    expect(twoAo12Over(rows(fill(Infinity, 12_400)), from, 12_000)).toBe(true);
    expect(twoAo12Over(rows(fill(Number.NaN, 12_400)), from, 12_000)).toBe(
      false,
    );
    // Fewer than 24 solves: no two whole twelves.
    expect(twoAo12Over(rows(fill(13_000, 13_000, 23)), from, 12_000)).toBe(
      false,
    );
  });

  test("two ao12 in a row are of today's solves only", () => {
    const from = dayRange(today)[0];
    // The 24th newest solve was yesterday: the older twelve is not today's.
    const list = rows(fill(13_000, 13_000));
    const last = list[23];
    if (last) last.at = from - 60_000;
    expect(twoAo12Over(list, from, 12_000)).toBe(false);
  });

  test("the ao12 advice follows the goal's puzzle and its threshold", () => {
    const goals = [ceiling({ ao12Ms: 11_500 })];
    const done = new Map([["solves-max", 30]]);
    const over = rows(fill(11_600, 11_700));
    expect(
      adviceFor({ ...base, goals, done, solve: solve(18), rows: over })?.kind,
    ).toBe("ao12");
    expect(
      adviceFor({
        ...base,
        goals: [ceiling({ ao12Ms: 11_500, event: "222" })],
        done,
        solve: solve(18),
        rows: over,
      }),
    ).toBeNull();
    expect(
      adviceFor({
        ...base,
        goals: [ceiling()],
        done,
        solve: solve(18),
        rows: over,
      }),
    ).toBeNull();
  });

  test("several at once: the ceiling first, then the averages, then the hour", () => {
    const goals = [ceiling({ night: true, ao12Ms: 11_000 })];
    const done = new Map([["solves-max", 150]]);
    const input = {
      ...base,
      goals,
      done,
      solve: solve(2),
      rows: rows(fill(12_000, 12_000), at(today, 2)),
    };
    expect(adviceFor(input)?.kind).toBe("ceiling");
    expect(adviceFor({ ...input, shown: new Set(["ceiling"]) })?.kind).toBe(
      "ao12",
    );
    expect(
      adviceFor({ ...input, shown: new Set(["ceiling", "ao12"]) })?.kind,
    ).toBe("night");
  });

  test("what was said is kept per local day in a synced setting", () => {
    expect(adviceKey("2026-12-10")).toBe("goals.advice.2026-12-10");
    expect([...parseShown(shownText(["night", "ceiling"]))].sort()).toEqual([
      "ceiling",
      "night",
    ]);
    expect(parseShown(null).size).toBe(0);
    expect(parseShown("{").size).toBe(0);
    expect([...parseShown('["night","nope",3]')]).toEqual(["night"]);
  });
});
