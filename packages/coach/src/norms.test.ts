import { expect, it } from "vitest";
import { fullTrace } from "./fixture";
import {
  analyseSolve,
  compareSplits,
  loadNorms,
  SPLIT_MARGIN_SECONDS,
} from "./index";

const times = (ms: number, n = 50) => Array<number>(n).fill(ms);
const split = (name: string, durationMs: number) => ({ name, durationMs });
const pressed = [
  split("Cross", 2500),
  split("F2L", 5200),
  split("OLL", 1300),
  split("PLL", 1000),
];

it("loads shares of a whole solve for two hands and for one", () => {
  const { version, source, shares, spread } = loadNorms();
  expect([version, source]).toEqual([2, "reconstructions"]);
  for (const row of [shares.two, shares.one]) {
    const values = Object.values(row);
    expect(values).toHaveLength(7);
    expect(values.every((s) => s > 0)).toBe(true);
    expect(values.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  }
  for (const value of Object.values(spread)) {
    expect(value).toBeGreaterThan(0.05);
    expect(value).toBeLessThan(0.5);
  }
});

it("has nothing to say of the split good solvers show, at any level", () => {
  for (const seconds of [7, 9, 14, 18, 25, 40]) {
    const typical = [
      split("Cross", 160 * seconds),
      split("F2L", 450 * seconds),
      split("OLL", 170 * seconds),
      split("PLL", 220 * seconds),
    ];
    expect(
      compareSplits(typical, times(1000 * seconds))?.findings,
      `${seconds}`,
    ).toEqual([]);
  }
});

it("uses the last 50 to 100 timed results", () => {
  expect(
    compareSplits(pressed, [...times(8000, 49), 0, NaN, Infinity]),
  ).toBeNull();
  expect(
    compareSplits(pressed, [50000, ...times(9000, 100), Infinity]),
  ).toMatchObject({ levelSeconds: 9, sampleSize: 100 });
  expect(
    compareSplits(pressed, [...times(11000, 30), ...times(9000, 30)]),
  ).toMatchObject({ levelSeconds: 10, sampleSize: 60 });
});

it("names a step only past what the case met can explain", () => {
  const report = compareSplits(pressed, times(9000));
  if (!report) throw Error();
  const { shares, spread } = loadNorms();
  const { two } = shares;
  expect(report.steps[0]).toMatchObject({
    name: "cross",
    share: 0.25,
    seconds: 2.5,
    normShare: two.cross,
    normSeconds: 9 * two.cross,
    spreadSeconds: 9 * two.cross * spread.cross,
  });
  expect(report.steps[1]?.normShare).toBeCloseTo(
    two.pair1 + two.pair2 + two.pair3 + two.pair4,
  );
  // 2.5 s against 1.55. The F2L is 1.2 s over, more than four pairs' luck.
  expect(report.findings.map((f) => f.evidence.interval.name)).toEqual([
    "cross",
    "F2L",
  ]);
  const cross = (extra: number, seconds: number) =>
    compareSplits(
      [
        split("Cross", (seconds * two.cross + extra) * 1000),
        split("F2L", 2000),
        split("LL", 1000),
      ],
      times(seconds * 1000),
    )?.findings.length;
  const luck = 9 * two.cross * spread.cross;
  expect(cross(luck, 9)).toBe(0);
  expect(cross(luck + 0.001, 9)).toBe(1);
  // For a very fast solver the case explains less than a gap worth naming.
  expect(cross(SPLIT_MARGIN_SECONDS, 5)).toBe(0);
  expect(cross(SPLIT_MARGIN_SECONDS + 0.001, 5)).toBe(1);
});

it("holds a one-handed solve against one-handed solves", () => {
  const { shares } = loadNorms();
  const steps = compareSplits(pressed, times(9000), "one")?.steps;
  expect(steps?.[0]?.normShare).toBe(shares.one.cross);
});

it("retains pressed pair labels and never attributes an unknown or overlapping split", async () => {
  const splits = [
    split("Cross", 1000),
    ...["1st pair", "Pair 2", "3-я пара", "4th pair"].map((name) =>
      split(name, 1500),
    ),
    split("LL", 3000),
  ];
  const record = await analyseSolve({
    scramble: "R",
    solution: null,
    holding: "UF",
    colours: ["D"],
    splits,
  });
  const report = compareSplits(record, times(10000));
  expect(report?.steps.map((s) => s.name)).toEqual([
    "cross",
    "1st pair",
    "2nd pair",
    "3rd pair",
    "4th pair",
    "LL",
  ]);
  expect(compareSplits([...splits, split("PLL", 20)], times(10000))).toBeNull();
  expect(
    compareSplits([split("Extra", 200), ...pressed], times(10000)),
  ).toBeNull();
  expect(
    compareSplits([split("Cross", -1), split("LL", 500)], times(10000)),
  ).toBeNull();
});

it("compares smart-cube steps including AUF with PLL, keeping joint durations together", async () => {
  const record = await analyseSolve(fullTrace());
  const report = compareSplits(record, times(7000));
  expect(report?.steps.map((s) => s.name)).toEqual([
    "cross",
    "1st pair",
    "2nd pair",
    "3rd pair",
    "4th pair",
    "OLL",
    "PLL",
  ]);
  expect(report?.steps.at(-1)?.seconds).toBe(1.9);
  expect(report?.steps.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1);
  const joint = await analyseSolve({
    scramble: "D R U R' D'",
    moves: "D R U' R' D'".split(" "),
    offsets: [0, 80, 160, 240, 320],
    ms: 320,
  });
  const row = compareSplits(joint, times(7000))?.steps.at(-1);
  expect(row?.seconds).toBe(0.32);
  expect(row?.name).toBe("3rd pair + 4th pair");
  expect(
    compareSplits(
      {
        ...record,
        steps: record.steps.map((s) => ({ ...s, measuredMs: null })),
      },
      times(7000),
    ),
  ).toBeNull();
});
