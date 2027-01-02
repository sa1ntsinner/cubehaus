import { expect, test } from "vitest";
import { progressViews, spreadOf } from "./progress-views";

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 10, day, hour, minute).getTime();

test("the spread takes few bars for few solves, and whole seconds where they fit", () => {
  const values = [...Array(12).fill(12_000), ...Array(4).fill(6_000), Infinity];
  const spread = spreadOf(values, "time");
  expect(spread?.step).toBe(1000);
  expect(spread?.bins.map(({ start }) => start)).toEqual([
    6000, 7000, 8000, 9000, 10_000, 11_000, 12_000,
  ]);
  expect(spread?.bins.at(0)?.count).toBe(4);
  expect(spread?.bins.at(-1)?.count).toBe(12);
  expect(spread).toMatchObject({ count: 16, dnf: 1, over: 0, median: 12_000 });
  expect(spread?.mean).toBe(10_500);
  // The barrier under the median, and the share of solves under it.
  expect(spread?.under).toEqual({ limit: 12_000, share: 0.25 });
});

test("the spread stops at the 99th percentile and counts the slower ones apart", () => {
  const values = Array.from({ length: 400 }, (_, i) => 10_000 + (i % 40) * 100);
  values.push(95_000, 120_000);
  const spread = spreadOf(values, "time");
  expect(spread?.over).toBe(2);
  expect(spread?.bins.length).toBeLessThanOrEqual(36);
  expect(spread?.bins.at(-1)?.start).toBeLessThan(15_000);
  expect(spread?.bins.reduce((sum, { count }) => sum + count, 0)).toBe(400);
});

test("one huge solve among few is past the plot too, and the rest keep their bars", () => {
  // Sixty solves between 11.00 and 14.00.
  const usual = Array.from({ length: 60 }, (_, i) => 11_000 + i * 50);
  const alone = spreadOf(usual, "time");
  expect(alone?.over).toBe(0);
  for (const slow of [30_000, 95_000]) {
    const spread = spreadOf([...usual, slow], "time");
    expect(spread?.step).toBe(alone?.step);
    expect(spread?.bins.length).toBe(alone?.bins.length);
    expect(spread?.over).toBe(1);
    // It counts in the figures all the same.
    expect(spread?.count).toBe(61);
  }
  // A slow tail that belongs to the solves stays on the plot.
  expect(spreadOf([...usual, 16_000], "time")?.over).toBe(0);
  // Solves all but alike are not cut to one bar by the first that differs a little.
  expect(spreadOf([...Array(20).fill(12_000), 12_500], "time")?.over).toBe(0);
});

test("the slow months of somebody who got faster stay on the plot", () => {
  const around = (level: number, count: number) =>
    Array.from({ length: count }, (_, i) => level + ((i * 37) % 100) * 20);
  for (const [now, before] of [
    [800, 200],
    [47, 13],
  ] as const) {
    const spread = spreadOf(
      [...around(25_000, before), ...around(11_000, now)],
      "time",
    );
    expect(spread?.over).toBeLessThanOrEqual((now + before) / 20);
  }
  // One of ten may still stand apart.
  expect(spreadOf([...around(11_000, 9), 95_000], "time")?.over).toBe(1);
});

test("too few solves have no spread, and Multi-Blind never has one", () => {
  expect(spreadOf([1, 2, 3], "time")).toBeNull();
  expect(spreadOf(Array(20).fill(5), "multi")).toBeNull();
  expect(spreadOf(Array(20).fill(30), "moves")?.step).toBe(1);
});

test("hours and weekdays count every attempt and average the finite ones", () => {
  // 2 November 2026 is a Monday.
  const startedAt = Float64Array.from([
    ...Array.from({ length: 21 }, (_, i) => at(2, 9, i)),
    ...Array.from({ length: 19 }, (_, i) => at(3, 21, i)),
  ]);
  const values = Float64Array.from([
    ...Array.from({ length: 20 }, (_, i) => (i % 2 ? 10_000 : 14_000)),
    Infinity,
    ...Array(19).fill(9000),
  ]);
  const views = progressViews(values, startedAt, {
    kind: "time",
    now: at(4, 12),
    period: "all",
  });
  expect(views.hours?.[9]).toEqual({ count: 21, mean: 12_000 });
  // Under twenty finite solves there is no mean.
  expect(views.hours?.[21]).toEqual({ count: 19, mean: null });
  expect(views.weekdays?.[0]).toEqual({ count: 21, mean: 12_000 });
  expect(views.weekdays?.[1]?.count).toBe(19);
  expect(views.periods).toEqual({ 30: 40, 90: 40, 365: 40, all: 40 });
});

test("the habits take the last 90 days once they hold enough beside older practice", () => {
  const now = at(30, 12);
  const day = 86_400_000;
  const old = Array.from(
    { length: 50 },
    (_, i) => now - 300 * day + i * 60_000,
  );
  const late = Array.from(
    { length: 120 },
    (_, i) => now - 5 * day + i * 60_000,
  );
  const startedAt = Float64Array.from([...old, ...late]);
  const values = Float64Array.from([
    ...Array(50).fill(20_000),
    ...Array(120).fill(10_000),
  ]);
  const auto = progressViews(values, startedAt, {
    kind: "time",
    now,
    period: null,
  });
  expect(auto.period).toBe(90);
  expect(auto.periods).toEqual({ 30: 120, 90: 120, 365: 170, all: 170 });
  expect(auto.spread?.count).toBe(120);
  const all = progressViews(values, startedAt, {
    kind: "time",
    now,
    period: "all",
  });
  expect(all.spread?.count).toBe(170);
  // The steadiness is the whole history's whatever the period.
  expect(auto.steady?.window).toBe(50);
});

test("a sitting's solves are measured against its median, by their order", () => {
  const startedAt: number[] = [];
  const values: number[] = [];
  // Six sittings of twelve solves an hour apart: the first two solves slow.
  for (let sitting = 0; sitting < 6; sitting++)
    for (let i = 0; i < 12; i++) {
      startedAt.push(at(2 + sitting, 18, i));
      values.push(i === 0 ? 13_000 : i === 1 ? 11_000 : 10_000);
    }
  const views = progressViews(
    Float64Array.from(values),
    Float64Array.from(startedAt),
    { kind: "time", now: at(20, 12), period: "all" },
  );
  expect(views.warm?.sittings).toBe(6);
  expect(views.warm?.points.length).toBe(12);
  // What the differences are drawn against: a twentieth of a second is no cliff.
  expect(views.warm?.level).toBe(10_000);
  expect(views.warm?.points[0]).toEqual({ delta: 3000, sittings: 6 });
  expect(views.warm?.points[1]?.delta).toBe(1000);
  expect(views.warm?.points[5]?.delta).toBe(0);
  // Fewest Moves has no clock to read: only the spread.
  const moves = progressViews(
    Float64Array.from(values.map((value) => value / 500)),
    Float64Array.from(startedAt),
    { kind: "moves", now: at(20, 12), period: "all" },
  );
  expect(moves.hours).toBeNull();
  expect(moves.warm).toBeNull();
  expect(moves.steady).toBeNull();
  expect(moves.spread?.count).toBe(72);
});

test("steadiness is the standard deviation of the window, falling as the solves even out", () => {
  const values = Float64Array.from({ length: 300 }, (_, i) =>
    i < 150 ? (i % 2 ? 14_000 : 10_000) : 12_000,
  );
  const startedAt = Float64Array.from({ length: 300 }, (_, i) => at(1, 0, i));
  const steady = progressViews(values, startedAt, {
    kind: "time",
    now: at(2, 12),
    period: "all",
  }).steady;
  expect(steady?.points[0]).toEqual({ index: 49, value: 2000 });
  expect(steady?.points.at(-1)).toEqual({ index: 299, value: 0 });
  expect(steady?.points.length).toBeLessThanOrEqual(240);
});

/** Numbers from 0 to 1, the same on every run. */
function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * A made-up history: some days with no solves, else one sitting or up to `sittings` of
 * them at a few usual hours, a form of the day, a level that falls, a pop now and then.
 * `faster` is what the solves from 20:00 to 21:00 have over the others, as a share;
 * `goodSunday` makes one Sunday of five sittings that much better.
 */
function madeUp(
  next: () => number,
  solves: number,
  {
    faster = 0,
    sittings = 1,
    form = 0.03,
    pops = 0.03,
    goodSunday = 0,
  }: Partial<
    Record<"faster" | "sittings" | "form" | "pops" | "goodSunday", number>
  > = {},
) {
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const hours = [9, 11, 13, 15, 17, 19, 20, 22];
  const usual = hours.filter((hour) => hour === 20 || next() < 0.6);
  const fall = next() * 0.15;
  const startedAt: number[] = [];
  const values: number[] = [];
  // The fourth Sunday, once there are others to stand beside it.
  let sundays = 0;
  for (let day = 1; values.length < solves; day++) {
    const good =
      goodSunday > 0 && new Date(at(day, 12)).getDay() === 0 && ++sundays === 4;
    if (!good && next() < 0.3) continue;
    const today = (1 + form * normal()) * (good ? 1 - goodSunday : 1);
    const many = good ? 5 : 1 + Math.floor(next() * sittings);
    const starts = [...(good ? hours : usual)]
      .map((hour) => ({ hour, order: next() }))
      .sort((a, b) => a.order - b.order)
      .slice(0, many)
      .map(({ hour }) => hour)
      .sort((a, b) => a - b);
    for (const start of starts) {
      const length = 8 + Math.floor((next() * 40) / many);
      const from = Math.floor(next() * 20);
      for (let i = 0; i < length && values.length < solves; i++) {
        const when = at(day, start, from + i);
        const level = 13_000 * (1 - fall * (values.length / solves)) * today;
        const pop = next() < pops ? 1.4 + next() : 1;
        const better = new Date(when).getHours() === 20 ? 1 - faster : 1;
        startedAt.push(Number(when));
        values.push(level * better * pop * (1 + 0.1 * normal()));
      }
    }
  }
  return progressViews(
    Float64Array.from(values),
    Float64Array.from(startedAt),
    {
      kind: "time",
      now: (startedAt.at(-1) as number) + 60_000,
      period: "all",
    },
  );
}

/** How often an hour or a weekday is called the fastest in such histories, as a share. */
function named(
  runs: number,
  solves: number,
  how: Parameters<typeof madeUp>[2],
) {
  const next = dice(20_261_226);
  let count = 0;
  for (let run = 0; run < runs; run++) {
    const { fastest } = madeUp(next, solves, how);
    if (fastest.hour !== null || fastest.weekday !== null) count++;
  }
  return count / runs;
}

// Whatever the practice looks like: one sitting a day or several, a steady form or one
// that swings from day to day, with pops and without.
for (const sittings of [1, 5])
  for (const form of [0.03, 0.05])
    for (const pops of [0, 0.05])
      test(`with no difference between them, an hour or a weekday is called the fastest in 5 histories of 100 at most: ${sittings} a day, form ${form}, pops ${pops}`, () => {
        for (const [solves, runs] of [
          [200, 400],
          [800, 400],
          [3000, 200],
        ] as const)
          expect(
            named(runs, solves, { sittings, form, pops }),
            `${solves} solves`,
          ).toBeLessThanOrEqual(0.05);
      }, 60_000);

test("one good Sunday of five sittings does not make Sunday the fastest day", () => {
  expect(named(400, 600, { goodSunday: 0.1 })).toBeLessThanOrEqual(0.05);
}, 60_000);

test("an hour that is faster is found once there are solves enough", () => {
  const next = dice(7);
  let found = 0;
  let wrong = 0;
  for (let run = 0; run < 100; run++) {
    const { fastest } = madeUp(next, 1500, { faster: 0.06, sittings: 3 });
    if (fastest.hour === 20) found++;
    else if (fastest.hour !== null) wrong++;
  }
  expect(found).toBeGreaterThan(70);
  expect(wrong).toBeLessThan(5);
  // The same difference over an evening or two proves nothing.
  expect(madeUp(next, 60, { faster: 0.06 }).fastest.hour).toBeNull();
});

test("a period without solves in the next session falls back to that session's usual period", () => {
  const now = at(30, 12);
  const values = new Float64Array(120).fill(15_000);
  const startedAt = new Float64Array(120).fill(now - 40 * 86_400_000);
  const views = progressViews(values, startedAt, {
    kind: "time",
    now,
    period: 30,
  });
  expect(views.periods[30]).toBe(0);
  expect(views.period).toBe("all");
  expect(views.spread?.count).toBe(120);
  expect(views.spread?.mean).toBe(15_000);
});
