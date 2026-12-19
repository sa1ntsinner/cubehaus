import type { TrainerAttempt } from "@cubehaus/storage";
import { describe, expect, it } from "vitest";
import { crossAttempt, lookAttempt } from "../trainers/log";
import {
  crossLevelOf,
  crossSpots,
  exerciseOf,
  f2lSpots,
  lookSpots,
  MAX_SPOTS,
  markSpots,
  practiceOf,
  rankSpots,
  type Spot,
  verdictOf,
  windowStart,
} from "./spots";

const H = 3600_000;
const FROM = 1_000 * H;
const TO = FROM + 7 * 24 * H;
const IN = FROM + H;

const cross = (shortest: number, own: number | null, at = IN) =>
  crossAttempt(
    {
      caseId: "seven",
      scramble: "R U F",
      cross: shortest,
      best: shortest + 1,
      planMs: 5000,
      execMs: 2000,
      crossSolved: true,
      pairSolved: null,
      limit: "15",
      own: own === null ? null : { count: own, moves: null },
    },
    at,
  );

const look = (
  set: "pll" | "oll",
  caseId: string,
  chose: string | null,
  at = IN,
  extra: { auf?: number; group?: string } = {},
) =>
  lookAttempt(
    set,
    {
      caseId,
      auf: extra.auf ?? 0,
      ms: 900,
      wrong: chose !== null,
      ...(chose ? { chose } : {}),
      group: extra.group,
    },
    at,
  );

let drillId = 0;
const drill = (
  setId: string,
  caseId: string,
  execMs: number,
  missed = false,
  at = IN,
): TrainerAttempt => ({
  id: `d${drillId++}`,
  setId,
  caseId,
  mode: "scramble",
  auf: 0,
  scramble: "R U R'",
  recogMs: null,
  execMs,
  missed,
  grade: missed ? "again" : "good",
  at,
});

describe("crossSpots", () => {
  it("names the shortest lengths where the plan ran over shortest + 1 often enough", () => {
    const attempts = [
      // 8 moves: 4 of 5 too long.
      cross(8, 10),
      cross(8, 11),
      cross(8, 9),
      cross(8, 12),
      cross(8, 10),
      // 6 moves: 1 of 6 too long, under the floor of two.
      cross(6, 8),
      cross(6, 7),
      cross(6, 6),
      cross(6, 7),
      cross(6, 6),
      cross(6, 7),
      // 7 moves: 3 of 4, too few tries to judge.
      cross(7, 9),
      cross(7, 10),
      cross(7, 9),
      cross(7, 8),
      // Out of the window, and one with no length.
      cross(5, 9, FROM - 1),
      cross(5, 9, TO),
      cross(5, null),
    ];
    const { spots, judged, seen } = crossSpots(attempts, FROM, TO);
    expect(seen).toBe(15);
    expect(judged).toBe(2);
    expect(spots).toEqual([
      {
        kind: "cross",
        key: "cross:8",
        optimum: 8,
        misses: 4,
        tries: 5,
        weight: 0.8,
      },
    ]);
  });
});

describe("lookSpots", () => {
  it("names which case was taken for which, by the share of the shown one's tries", () => {
    const attempts = [
      ...Array.from({ length: 6 }, () => look("pll", "pll-ga", null)),
      look("pll", "pll-ga", "pll-gc"),
      look("pll", "pll-ga", "pll-gc"),
      look("pll", "pll-ga", "pll-gc"),
      look("pll", "pll-ga", "pll-gb"),
      // Gc shown 5 times, once taken for Ga: one is not a pattern.
      ...Array.from({ length: 4 }, () => look("pll", "pll-gc", null)),
      look("pll", "pll-gc", "pll-ga"),
      // A wrong answer from before the pick was kept: counted as shown, never a pair.
      { ...look("pll", "pll-ga", "pll-gd"), scramble: null },
      // Out of the window.
      look("pll", "pll-ga", "pll-gc", TO + 1),
    ];
    const { spots, judged, seen } = lookSpots("pll", attempts, FROM, TO);
    expect(seen).toBe(16);
    expect(judged).toBe(2);
    expect(spots).toHaveLength(1);
    expect(spots[0]).toMatchObject({
      kind: "look",
      set: "pll",
      caseId: "pll-ga",
      chose: "pll-gc",
      misses: 3,
      tries: 11,
      group: null,
    });
    expect(spots[0]?.weight).toBeCloseTo(3 / 11);
  });

  it("keeps the group when every confusion happened in one group that holds both", () => {
    const attempts = [
      ...Array.from({ length: 3 }, () =>
        look("pll", "pll-ga", null, IN, { group: "bars" }),
      ),
      look("pll", "pll-ga", "pll-gc", IN, { auf: 1, group: "bars" }),
      look("pll", "pll-ga", "pll-gc", IN, { auf: 1 }),
    ];
    const where = {
      groupOf: (_caseId: string, auf: number) => (auf === 1 ? "bars" : "epll"),
      holds: (group: string, caseId: string) =>
        group === "bars" && caseId === "pll-gc",
    };
    expect(lookSpots("pll", attempts, FROM, TO, where).spots[0]?.group).toBe(
      "bars",
    );
    // A group that does not hold the case picked: All, with look-alikes.
    const elsewhere = { ...where, holds: () => false };
    expect(
      lookSpots("pll", attempts, FROM, TO, elsewhere).spots[0]?.group,
    ).toBeNull();
    // Confusions in two groups: All.
    const split = [
      ...attempts,
      look("pll", "pll-ga", "pll-gc", IN, { group: "epll" }),
    ];
    expect(lookSpots("pll", split, FROM, TO, where).spots[0]?.group).toBeNull();
  });
});

describe("f2lSpots", () => {
  it("names the Mine cases that are missed or slow against the person's usual", () => {
    // The usual: the median clean attempt of every F2L drill in the window, 1.6 s.
    const usual = Array.from({ length: 20 }, (_, i) =>
      drill("f2l", `fr-${i % 4}`, 1500 + (i % 3) * 100),
    );
    const slowCase = [
      drill("f2l", "fr-slow", 2600),
      drill("f2l", "fr-slow", 2400),
      drill("f2l", "fr-slow", 2500),
      drill("f2l", "fr-slow", 1500),
      drill("f2l", "fr-slow", 0, true),
    ];
    const fine = Array.from({ length: 5 }, () =>
      drill("f2l-left", "fl-fine", 1600),
    );
    // Slow, but not in Mine.
    const notMine = Array.from({ length: 5 }, () =>
      drill("f2l", "fr-other", 3000),
    );
    const { spots, judged, seen } = f2lSpots(
      [
        {
          set: "f2l",
          mine: ["fr-slow", "fr-0", "fr-few"],
          attempts: [...usual, ...slowCase, ...notMine],
        },
        { set: "f2l-left", mine: ["fl-fine"], attempts: fine },
      ],
      FROM,
      TO,
    );
    expect(seen).toBe(35);
    // fr-slow, fr-0 (five of the usual), fl-fine; fr-few has none.
    expect(judged).toBe(3);
    expect(spots).toHaveLength(1);
    expect(spots[0]).toMatchObject({
      kind: "f2l",
      set: "f2l",
      caseId: "fr-slow",
      misses: 4,
      tries: 5,
      weight: 0.8,
      medianMs: 2450,
      missed: 1,
    });
    expect(spots[0]?.kind === "f2l" && spots[0].usualMs).toBe(1600);
  });

  it("judges nothing while the usual rests on too few attempts", () => {
    const few = Array.from({ length: 6 }, () => drill("f2l", "a", 3000));
    const { spots, judged } = f2lSpots(
      [{ set: "f2l", mine: ["a"], attempts: few }],
      FROM,
      TO,
    );
    expect(spots).toEqual([]);
    expect(judged).toBe(0);
  });
});

describe("markSpots", () => {
  it("names the marks by their share of the marked solves", () => {
    const marked = [
      ...Array.from({ length: 6 }, (_, i) => ({
        startedAt: IN + i,
        mark: "f2l" as const,
      })),
      { startedAt: IN, mark: "cross" as const },
      { startedAt: IN, mark: "cross" as const },
      { startedAt: IN, mark: "lockup" as const },
      { startedAt: TO, mark: "pll" as const },
    ];
    const { spots, judged, seen } = markSpots(marked, FROM, TO);
    expect(seen).toBe(9);
    expect(judged).toBe(1);
    expect(spots.map((spot) => spot.key)).toEqual(["mark:f2l", "mark:cross"]);
    expect(spots[0]).toMatchObject({ misses: 6, tries: 9 });
    expect(spots[0]?.weight).toBeCloseTo(6 / 9);
  });

  it("says nothing under five marked solves", () => {
    const marked = Array.from({ length: 4 }, () => ({
      startedAt: IN,
      mark: "oll" as const,
    }));
    expect(markSpots(marked, FROM, TO)).toEqual({
      spots: [],
      judged: 0,
      seen: 4,
    });
  });
});

describe("rankSpots", () => {
  const spot = (key: string, weight: number, misses: number): Spot => ({
    kind: "cross",
    key,
    optimum: 7,
    weight,
    misses,
    tries: 10,
  });

  it("puts the weakest first, the more often met first on a tie, and keeps a dozen", () => {
    const ranked = rankSpots([
      [spot("a", 0.3, 3), spot("b", 0.9, 9)],
      [spot("c", 0.3, 6)],
      Array.from({ length: 20 }, (_, i) => spot(`z${i}`, 0.25, 2)),
    ]);
    expect(ranked.slice(0, 3).map((each) => each.key)).toEqual(["b", "c", "a"]);
    expect(ranked).toHaveLength(MAX_SPOTS);
  });
});

describe("verdictOf", () => {
  const none = { spots: [], judged: 0, seen: 0 };
  it("tells a list, nothing standing out, too little, and nothing at all apart", () => {
    expect(
      verdictOf([
        none,
        {
          spots: [
            {
              kind: "cross",
              key: "x",
              optimum: 7,
              weight: 1,
              misses: 5,
              tries: 5,
            },
          ],
          judged: 1,
          seen: 5,
        },
      ]),
    ).toBe("spots");
    expect(verdictOf([none, { spots: [], judged: 2, seen: 12 }])).toBe("clear");
    expect(verdictOf([none, { spots: [], judged: 0, seen: 3 }])).toBe("thin");
    expect(verdictOf([none, none])).toBe("empty");
  });
});

describe("windowStart", () => {
  it("starts at local midnight, the days counting today", () => {
    const now = new Date(2026, 11, 10, 18, 30).getTime();
    expect(windowStart(now, 7)).toBe(new Date(2026, 11, 4).getTime());
    expect(windowStart(now, 30)).toBe(new Date(2026, 10, 11).getTime());
  });
});

describe("exerciseOf", () => {
  const mine = { f2l: 2, "f2l-left": 5 };

  it("opens Cross at the level of the length, on the cross alone", () => {
    expect(crossLevelOf(4)).toBe("five");
    expect(crossLevelOf(5)).toBe("five");
    expect(crossLevelOf(8)).toBe("eight");
    expect(
      exerciseOf(
        { kind: "cross", key: "", optimum: 6, weight: 1, misses: 3, tries: 5 },
        mine,
      ),
    ).toEqual({
      route: "#/trainers/cross/practice/cross",
      choices: [["trainers.cross.level", "six"]],
    });
  });

  it("opens the F2L drill of the slot with the case next", () => {
    expect(
      exerciseOf(
        {
          kind: "f2l",
          key: "",
          set: "f2l-back",
          caseId: "br-7",
          medianMs: 2000,
          usualMs: 1500,
          missed: 0,
          weight: 1,
          misses: 3,
          tries: 5,
        },
        mine,
      ),
    ).toEqual({
      route: "#/trainers/f2l-back/practice",
      choices: [],
      first: { set: "f2l-back", caseId: "br-7" },
    });
  });

  it("opens Recognise in the group that holds both, else All with look-alikes", () => {
    const base = {
      kind: "look" as const,
      key: "",
      caseId: "a",
      chose: "b",
      weight: 1,
      misses: 3,
      tries: 5,
    };
    expect(exerciseOf({ ...base, set: "pll", group: "bars" }, mine)).toEqual({
      pair: ["a", "b"],
      route: "#/trainers/pll/practice/recognise/bars",
      choices: [],
    });
    expect(exerciseOf({ ...base, set: "pll", group: null }, mine)).toEqual({
      pair: ["a", "b"],
      route: "#/trainers/pll/practice/recognise/all",
      choices: [["trainers.look.answer", "near"]],
    });
    expect(exerciseOf({ ...base, set: "oll", group: null }, mine)).toEqual({
      pair: ["a", "b"],
      route: "#/trainers/oll/practice/recognise",
      choices: [
        ["trainers.oll.group", "all"],
        ["trainers.look.answer", "near"],
      ],
    });
  });

  it("leads each mark to the trainer of that step", () => {
    const mark = (step: "cross" | "f2l" | "oll" | "pll" | "lockup") =>
      exerciseOf(
        {
          kind: "mark",
          key: "",
          mark: step,
          weight: 1,
          misses: 3,
          tries: 5,
        },
        mine,
      );
    expect(mark("cross").route).toBe("#/trainers/cross/practice/cross");
    // F2L: the slot with the most cases in Mine, on Mine.
    expect(mark("f2l")).toEqual({
      route: "#/trainers/f2l-left/practice",
      choices: [["trainer.pool.f2l-left", "mine"]],
    });
    expect(
      exerciseOf(
        { kind: "mark", key: "", mark: "f2l", weight: 1, misses: 3, tries: 5 },
        {},
      ),
    ).toEqual({ route: "#/trainers/f2l/practice", choices: [] });
    expect(mark("oll").route).toBe("#/trainers/oll/practice/recognise");
    expect(mark("pll").route).toBe("#/trainers/pll/practice/recognise");
    expect(mark("lockup").route).toBe("#/trainers/slow/practice");
  });
});

describe("practiceOf", () => {
  it("leads a solve's mark to its step's trainer; a lockup to none", () => {
    expect(practiceOf("cross", {})?.route).toBe(
      "#/trainers/cross/practice/cross",
    );
    expect(practiceOf("oll", {})?.route).toBe(
      "#/trainers/oll/practice/recognise",
    );
    expect(practiceOf("pll", {})?.route).toBe(
      "#/trainers/pll/practice/recognise",
    );
    expect(practiceOf("f2l", { "f2l-back": 2 })).toEqual({
      route: "#/trainers/f2l-back/practice",
      choices: [["trainer.pool.f2l-back", "mine"]],
    });
    expect(practiceOf("lockup", {})).toBeNull();
  });

  it("starts F2L on the case the person named, only for F2L", () => {
    const named = { set: "f2l-left", caseId: "f2l-left-23" };
    expect(practiceOf("f2l", {}, named)).toEqual({
      route: "#/trainers/f2l-left/practice",
      choices: [["trainer.pool.f2l-left", "mine"]],
      first: named,
    });
    expect(practiceOf("pll", {}, named)?.first).toBeUndefined();
  });
});
