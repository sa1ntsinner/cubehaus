import { describe, expect, it } from "vitest";
import {
  cleanFlags,
  DAY,
  masteryOf,
  poolToday,
  targetFor,
  usualMs,
} from "./mastery";
import type { AttemptLike } from "./schedule";

// Today starts at day 100; an attempt `day` days ago at `n` minutes past its noon.
const dayStart = new Date(1970, 0, 101).getTime();
const now = dayStart + DAY / 2;
let minute = 0;
const at = (ago: number) => dayStart - ago * DAY + DAY / 2 + minute++ * 60_000;
const hit = (ago: number, execMs = 2000, recogMs: number | null = null) =>
  ({ caseId: "t", execMs, recogMs, missed: false, at: at(ago) }) as AttemptLike;
const miss = (ago: number) =>
  ({ caseId: "t", execMs: 4000, missed: true, at: at(ago) }) as AttemptLike;
const run = (ago: number, count: number, ms = 2000) =>
  Array.from({ length: count }, () => hit(ago, ms));
const judge = (
  attempts: AttemptLike[],
  more: Partial<Parameters<typeof masteryOf>[0]> = {},
) =>
  masteryOf({
    caseId: "t",
    attempts,
    turns: 10,
    setMedian: null,
    dueAt: null,
    now,
    dayStart,
    ...more,
  });
/** Enough on three days over nine: mastered unless something else is wrong. */
const earned = () => [...run(9, 4), ...run(5, 4), ...run(2, 4)];

describe("how many clean attempts a day asks", () => {
  it("fewer for a short algorithm, two more for a new case", () => {
    expect(
      [6, 8, 9, 13, 14, 21].map((turns) => targetFor(turns, false)),
    ).toEqual([3, 3, 4, 4, 5, 5]);
    expect(targetFor(10, true)).toBe(6);
  });
});

describe("a clean attempt", () => {
  it("is not missed and not slow against the case's own times", () => {
    const attempts = [...run(0, 5), hit(0, 2400), hit(0, 2600), miss(0)];
    expect(cleanFlags(attempts)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it("counts every attempt not missed while there are too few to know the usual time", () => {
    expect(cleanFlags([hit(0, 1000), hit(0, 9000)])).toEqual([true, true]);
  });

  it("is judged on recognition apart from execution, where it was timed", () => {
    const attempts = [
      hit(0, 2000, 800),
      hit(0, 2000, 800),
      hit(0, 2000, 800),
      hit(0, 2000, 1300),
      hit(0, 2000, null),
    ];
    expect(cleanFlags(attempts)).toEqual([true, true, true, false, true]);
  });
});

describe("the verdict", () => {
  it("is new with no attempt, and asks a new case for more", () => {
    expect(judge([])).toMatchObject({
      verdict: "new",
      done: false,
      target: 6,
      clean: 0,
      medianMs: null,
      trend: null,
    });
  });

  it("is learning with too few today, and says how many of how many", () => {
    const some = judge(run(0, 3));
    expect(some).toMatchObject({
      verdict: "learning",
      done: false,
      reason: { kind: "count", clean: 3, target: 6, missed: false },
    });
  });

  it("is enough for today after the clean attempts a new case is asked for", () => {
    expect(judge(run(0, 6))).toMatchObject({
      verdict: "today",
      done: true,
      clean: 6,
      reason: { kind: "today", target: 6, days: 1 },
    });
  });

  it("asks a case drilled on three days before for the plain count", () => {
    const old = [...run(20, 2), ...run(19, 2), ...run(18, 2)];
    expect(judge([...old, ...run(0, 3)])).toMatchObject({
      verdict: "learning",
      clean: 3,
      target: 4,
    });
    expect(judge([...old, ...run(0, 4)])).toMatchObject({
      verdict: "today",
      done: true,
    });
  });

  it("lets one slow attempt among good ones cost one repetition, not the day", () => {
    const old = [...run(20, 2), ...run(19, 2), ...run(18, 2)];
    const outlier = [...old, ...run(0, 2), hit(0, 5000), ...run(0, 1)];
    expect(judge(outlier)).toMatchObject({ verdict: "learning", clean: 3 });
    expect(judge([...outlier, hit(0)])).toMatchObject({
      verdict: "today",
      done: true,
    });
    // Ending on the slow one is not enough.
    expect(judge([...old, ...run(0, 4), hit(0, 5000)]).done).toBe(false);
  });

  it("starts the count again after a miss", () => {
    const old = [...run(20, 2), ...run(19, 2), ...run(18, 2)];
    const after = [...old, ...run(0, 3), miss(0), ...run(0, 3)];
    expect(judge(after)).toMatchObject({
      verdict: "learning",
      reason: { kind: "count", clean: 3, target: 4, missed: true },
    });
    expect(judge([...after, hit(0)]).done).toBe(true);
  });

  it("is mastered after enough on three days over a week, and then rests until due", () => {
    expect(judge(earned())).toMatchObject({
      verdict: "mastered",
      done: true,
      reason: { kind: "mastered", days: 3, span: 7, due: false },
    });
    // Three days in a row are not spaced.
    expect(judge([...run(3, 4), ...run(2, 4), ...run(1, 4)]).verdict).toBe(
      "learning",
    );
    // Two days are not three.
    expect(judge([...run(9, 4), ...run(1, 4)]).verdict).toBe("learning");
  });

  it("asks a mastered case that is due for two clean attempts", () => {
    const due = { dueAt: now - 1 };
    expect(judge(earned(), due)).toMatchObject({
      verdict: "mastered",
      done: false,
      target: 2,
    });
    expect(judge([...earned(), ...run(0, 2)], due)).toMatchObject({
      verdict: "mastered",
      done: true,
    });
  });

  it("falls back on a miss after mastery", () => {
    const fallen = judge([...earned(), miss(0)]);
    expect(fallen).toMatchObject({
      verdict: "slipping",
      done: false,
      reason: { kind: "missed", misses: 1 },
      target: 4,
    });
    // Ten attempts without a miss later it is mastered again.
    expect(
      judge([...earned(), miss(1), ...run(1, 5), ...run(0, 5)]).verdict,
    ).toBe("mastered");
  });

  it("falls back when the times drift slower", () => {
    const drifting = judge([
      ...earned(),
      ...run(1, 5, 2450),
      ...run(0, 5, 2600),
    ]);
    expect(drifting.verdict).toBe("slipping");
    expect(drifting.reason).toMatchObject({ kind: "slower" });
    expect(drifting.trend).toBe("slower");
  });

  it("is not mastered while slow against the set", () => {
    expect(judge(earned(), { setMedian: 1500 })).toMatchObject({
      verdict: "slipping",
      reason: { kind: "slow-in-set" },
    });
    expect(judge(earned(), { setMedian: 1700 }).verdict).toBe("mastered");
  });

  it("gives the figures the table shows", () => {
    const m = judge([
      ...run(9, 4, 2200),
      ...run(5, 4, 2100),
      hit(2, 2000, 700),
      hit(2, 1900, 900),
      hit(2, 1800, 800),
      hit(2, 1700, 800),
    ]);
    expect(m).toMatchObject({
      all: 12,
      today: 0,
      bestMs: 1700,
      medianMs: 2100,
      recogMs: 800,
      cleanRate: 1,
      trend: "faster",
    });
  });

  it("reads only the case's own attempts, in the order of their dates", () => {
    const mine = run(0, 6);
    const other = { ...hit(0), caseId: "y", missed: true };
    expect(judge([other, ...[...mine].reverse()])).toMatchObject({
      verdict: "today",
      all: 6,
    });
  });

  it("gives the same verdict for the same history", () => {
    const history = [...earned(), miss(1), ...run(0, 3)];
    expect(judge(history)).toEqual(judge([...history]));
  });

  it("keeps the evenings and mornings on their own days across daylight saving", () => {
    const previous = process.env.TZ;
    process.env.TZ = "Europe/Berlin";
    try {
      const start = new Date(2026, 3, 4).getTime();
      const daily = (at: number) => run(0, 4).map((a) => ({ ...a, at }));
      const history = [
        ...daily(new Date(2026, 2, 28, 23, 30).getTime()),
        ...daily(new Date(2026, 2, 29, 0, 30).getTime()),
        ...daily(new Date(2026, 3, 4, 10).getTime()),
      ];
      expect(
        judge(history, { dayStart: start, now: start + 12 * 3_600_000 }),
      ).toMatchObject({
        verdict: "mastered",
        reason: { kind: "mastered", days: 3, span: 7 },
      });
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });

  it("reads the best time and count of a very long history", () => {
    const history = Array.from({ length: 300_000 }, (_, i) => ({
      caseId: "t",
      at: dayStart + i * 100,
      execMs: i === 10 ? 1234 : 2000,
      missed: false,
    }));
    expect(judge(history)).toMatchObject({
      all: 300_000,
      today: 300_000,
      medianMs: 2000,
      bestMs: 1234,
      done: true,
    });
  });
});

it("a case's usual time is the median of Results", () => {
  const history = [
    ...run(20, 9, 3000),
    ...run(1, 7, 1900),
    miss(0),
    hit(0, 5000),
    ...run(0, 4, 1700),
    hit(0, 1800, 400),
  ];
  expect(usualMs(history, "t")).toBe(judge(history).medianMs);
  expect(usualMs(history, "other")).toBeNull();
});

describe("a pool today", () => {
  it("counts the cases done and names the ones left", () => {
    const done = judge(run(0, 6));
    const left = { ...judge(run(0, 2)), caseId: "y" };
    expect(poolToday([done, left])).toEqual({ left: ["y"], done: 1, of: 2 });
  });
});
