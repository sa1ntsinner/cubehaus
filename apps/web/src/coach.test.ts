import { type Coach, type CoachInsight, coach } from "@cubehaus/coach/history";
import { trendOf, tTwoSided, welch } from "@cubehaus/coach/stats";
import { expect, test } from "vitest";
import { dailyMedians } from "./day";
import { type History, history } from "./testing/coach-history";

function read(
  made: History,
  extra: { splits?: never; crossLength?: undefined } = {},
): Coach {
  return coach(
    {
      values: made.values,
      startedAt: made.startedAt,
      plus2: made.plus2,
      inspectionMs: made.inspectionMs,
      crossLength: made.crossLength,
      recent: dailyMedians(made.startedAt, made.values, made.now, 90, "UTC"),
      ...extra,
    },
    { now: made.now, from: 0, timeZone: "UTC" },
  );
}

function one<Kind extends CoachInsight["kind"]>(result: Coach, kind: Kind) {
  return result.insights.find((each) => each.kind === kind) as
    | Extract<CoachInsight, { kind: Kind }>
    | undefined;
}

const kinds = (result: Coach) => result.insights.map((each) => each.kind);

test("the p values are Student's", () => {
  // Two-sided critical values: t = 2.228 at 10 degrees of freedom is p = 0.05.
  expect(tTwoSided(2.228, 10)).toBeCloseTo(0.05, 3);
  expect(tTwoSided(3.169, 10)).toBeCloseTo(0.01, 3);
  expect(tTwoSided(1.96, 1e6)).toBeCloseTo(0.05, 3);
  expect(tTwoSided(0, 5)).toBe(1);
  expect(welch([1, 2, 3, 4, 5], [1, 2, 3, 4, 5]).p).toBe(1);
  const line = trendOf([0, 1, 2, 3, 4, 5, 6, 7], [8, 7, 6, 5, 4, 3, 2, 1]);
  expect(line?.slope).toBe(-1);
  expect(line?.last).toBe(1);
  expect(line?.p).toBeLessThan(0.001);
});

test("with no effect planted the analyser says nothing", () => {
  // Histories of several sizes and habits, each pure noise around a level that holds.
  const said: string[] = [];
  for (let seed = 1; seed <= 24; seed++) {
    const made = history(seed, {
      days: seed % 3 === 0 ? 60 : seed % 3 === 1 ? 150 : 300,
      sitting: seed % 2 ? [20, 60] : [40, 140],
      practice: seed % 4 === 0 ? 0.5 : 0.85,
    });
    const result = read(made);
    expect(result.state).toBe("ready");
    for (const each of result.insights)
      if (each.kind !== "plateau") said.push(`${seed}:${each.kind}`);
  }
  expect(said).toEqual([]);
});

test("a level that holds for months is a plateau, and noise is not a pace", () => {
  const result = read(history(7, { days: 150 }));
  expect(one(result, "plateau")).toMatchObject({ kind: "plateau" });
  expect(one(result, "plateau")?.atMs).toBeGreaterThan(13_600);
  expect(one(result, "plateau")?.atMs).toBeLessThan(14_300);
  expect(one(result, "pace")).toBeUndefined();
});

test("too few solves are said to be too few", () => {
  const made = history(3, { days: 2, sitting: [10, 20] });
  const result = read(made);
  expect(result.state).toBe("few");
  expect(result.insights).toEqual([]);
  expect(result.least).toEqual({ solves: 100, sittings: 5 });
});

test("evenings 0.4 s faster are found, with their size", () => {
  const result = read(
    history(11, {
      days: 150,
      planted: { hours: { from: 17, to: 22, ms: -400 } },
    }),
  );
  const found = one(result, "hours");
  expect(found).toMatchObject({ block: 2, from: 17, to: 22, chart: "hours" });
  expect(found?.deltaMs).toBeLessThan(-250);
  expect(found?.deltaMs).toBeGreaterThan(-550);
  expect(kinds(result).filter((kind) => kind !== "plateau")).toEqual(["hours"]);
});

test("a slow weekday is found", () => {
  const result = read(
    history(12, { days: 300, planted: { weekday: { day: 0, ms: 500 } } }),
  );
  const found = one(result, "weekday");
  expect(found?.day).toBe(0);
  expect(found?.deltaMs).toBeGreaterThan(300);
  expect(found?.deltaMs).toBeLessThan(700);
});

test("a warm-up of 8 solves is found as about 8", () => {
  const flat = one(
    read(history(13, { days: 150, planted: { warm: { solves: 8, ms: 900 } } })),
    "warm",
  );
  expect(flat?.solves).toBeGreaterThanOrEqual(7);
  expect(flat?.solves).toBeLessThanOrEqual(9);
  expect(flat?.firstMs).toBeGreaterThan(600);
  expect(flat?.firstMs).toBeLessThan(1200);
  // One that fades out is over when it can no longer be told from noise.
  const fading = one(
    read(
      history(14, {
        days: 150,
        planted: { warm: { solves: 8, ms: 1500, ramp: true } },
      }),
    ),
    "warm",
  );
  expect(fading?.solves).toBeGreaterThanOrEqual(5);
  expect(fading?.solves).toBeLessThanOrEqual(9);
});

test("fatigue after 60 solves is found near 60", () => {
  const result = read(
    history(15, {
      days: 150,
      sitting: [50, 140],
      planted: { fatigue: { after: 60, ms: 600 } },
    }),
  );
  const found = one(result, "fatigue");
  expect(found?.after).toBeGreaterThanOrEqual(50);
  expect(found?.after).toBeLessThanOrEqual(70);
  expect(found?.deltaMs).toBeGreaterThan(350);
  expect(found?.minutes).toBeGreaterThan(15);
});

test("tilt after a DNF is found, and no tilt after a bad solve is invented", () => {
  const result = read(history(16, { days: 300, planted: { afterDnf: 900 } }));
  const found = result.insights.filter((each) => each.kind === "after");
  expect(found.map((each) => each.what)).toEqual(["dnf"]);
  expect(found[0]?.deltaMs).toBeGreaterThan(550);
  expect(found[0]?.deltaMs).toBeLessThan(1250);
});

test("a slow first day after a week away is found", () => {
  const breaks = [20, 50, 80, 110, 140, 170, 200, 230, 260].map(
    (day) => [day, 8] as const,
  );
  const result = read(
    history(17, { days: 290, breaks, planted: { afterBreak: 800 } }),
  );
  const found = one(result, "gap");
  expect(found?.gap).toBe("long");
  expect(found?.deltaMs).toBeGreaterThan(500);
  expect(found?.days).toBe(9);
});

test("a steady fall is a pace with a barrier ahead, and a rise is said too", () => {
  const faster = one(
    read(history(18, { days: 90, level: 15_000, planted: { perDay: -12 } })),
    "pace",
  );
  // 12 ms a day is 0.084 a week.
  expect(faster?.perWeekMs).toBeLessThan(-55);
  expect(faster?.perWeekMs).toBeGreaterThan(-115);
  expect(faster?.barrierMs).toBe(13_000);
  expect(faster?.inWeeks).toBeGreaterThan(4);
  expect(faster?.inWeeks).toBeLessThan(20);
  const slower = one(
    read(history(19, { days: 90, planted: { perDay: 12 } })),
    "slower",
  );
  expect(slower?.perWeekMs).toBeGreaterThan(55);
});

test("what the slowest solves cost is counted", () => {
  const result = read(
    history(20, {
      days: 120,
      planted: { disasters: { share: 0.05, ms: 9000 } },
    }),
  );
  const found = one(result, "outliers");
  expect(found?.count).toBeGreaterThan(found ? found.of * 0.03 : 0);
  // A twentieth of the solves, 6.75 s slower on average: about 0.34 on the mean.
  expect(found?.costMs).toBeGreaterThan(220);
  expect(found?.costMs).toBeLessThan(460);
});

test("a DNF rate that rose is found", () => {
  const result = read(
    history(21, {
      days: 120,
      planted: { lateDnf: { solves: 500, share: 0.09 } },
    }),
  );
  const found = result.insights.find(
    (each) => each.kind === "rate" && each.what === "dnf",
  );
  expect(found).toMatchObject({ window: 500 });
  expect(found && found.kind === "rate" && found.to).toBeGreaterThan(0.05);
});

test("longer inspection that pays is found", () => {
  const found = one(
    read(history(22, { days: 150, planted: { inspection: 120 } })),
    "inspection",
  );
  expect(found?.deltaMs).toBeLessThan(-250);
  expect(found?.splitMs).toBeGreaterThan(9000);
  expect(found?.splitMs).toBeLessThan(11_000);
});

test("a cross that costs more than a planned one is found, with its inspection", () => {
  const found = one(
    read(history(31, { days: 90, planted: { cross: { ms: 350, look: 100 } } })),
    "cross",
  );
  expect(found?.perMoveMs).toBeGreaterThan(280);
  expect(found?.perMoveMs).toBeLessThan(420);
  // A planned move is a hundredth of the level.
  expect(found?.plannedMs).toBeGreaterThan(130);
  expect(found?.plannedMs).toBeLessThan(150);
  expect(found?.inspectionMs).toBeGreaterThan(9000);
  expect(found?.inspectionMs).toBeLessThan(11_000);
  // The look hardly grows with the cross: under a second from easy to hard.
  expect((found?.hardMs ?? 0) - (found?.easyMs ?? 0)).toBeLessThan(1000);
});

test("a cross that costs what a planned one does is not a finding", () => {
  for (const seed of [32, 33, 34]) {
    const result = read(
      history(seed, { days: 90, planted: { cross: { ms: 130 } } }),
    );
    expect(kinds(result)).not.toContain("cross");
  }
  // Without the scrambles' crosses nothing is said of them.
  const result = read(
    history(35, { days: 90, planted: { cross: { ms: 400 } } }),
    { crossLength: undefined },
  );
  expect(kinds(result)).not.toContain("cross");
});

test("a longer look at a harder cross is not mistaken for a slower look", () => {
  // Hard scrambles take a longer look and a longer solve; the look itself does nothing.
  const made = history(36, {
    days: 150,
    planted: { cross: { ms: 450, look: 1800 } },
  });
  const blind = one(read(made, { crossLength: undefined }), "inspection");
  expect(blind?.deltaMs).toBeGreaterThan(0);
  expect(kinds(read(made))).not.toContain("inspection");
  // A look that does pay is still found with the crosses known.
  const pays = one(
    read(
      history(37, {
        days: 150,
        planted: { inspection: 120, cross: { ms: 300, look: 600 } },
      }),
    ),
    "inspection",
  );
  expect(pays?.deltaMs).toBeLessThan(-250);
});

test("a part that stood still while the rest got faster is found", () => {
  const made = history(23, { days: 60 });
  const splits = Array.from({ length: 600 }, (_, index) => {
    const wobble = 1 + Math.sin(index * 12.9898) * 0.08;
    const rest = 1 - (index / 600) * 0.12;
    return [
      { name: "Cross", durationMs: Math.round(1800 * rest * wobble) },
      { name: "F2L", durationMs: Math.round(7000 * rest * (2 - wobble)) },
      { name: "LL", durationMs: Math.round(4200 * wobble) },
    ];
  });
  const result = coach(
    { values: made.values, startedAt: made.startedAt, splits },
    { now: made.now, from: 0, timeZone: "UTC" },
  );
  const found = one(result, "splits");
  expect(found?.part).toBe("LL");
  expect(found?.restChange).toBeLessThan(-0.04);
  // And parts that all moved together say nothing.
  const even = splits.map((parts, index) =>
    parts.map((part) =>
      part.name === "LL"
        ? {
            ...part,
            durationMs: Math.round(
              part.durationMs * (1 - (index / 600) * 0.12),
            ),
          }
        : part,
    ),
  );
  expect(
    one(
      coach(
        { values: made.values, startedAt: made.startedAt, splits: even },
        { now: made.now, from: 0, timeZone: "UTC" },
      ),
      "splits",
    ),
  ).toBeUndefined();
});

// The bound is loose on purpose: a shared build machine is several times slower than a laptop.
test("100,000 solves are read in a moment", () => {
  const made = history(24, { days: 1400, sitting: [50, 110] });
  expect(made.values.length).toBeGreaterThan(90_000);
  const recent = dailyMedians(made.startedAt, made.values, made.now, 90, "UTC");
  const started = performance.now();
  coach({ ...made, recent }, { now: made.now, from: 0, timeZone: "UTC" });
  expect(performance.now() - started).toBeLessThan(1500);
});
