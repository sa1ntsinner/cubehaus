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

test("too few solves have no spread, and Multi-Blind never has one", () => {
  expect(spreadOf([1, 2, 3], "time")).toBeNull();
  expect(spreadOf(Array(20).fill(5), "multi")).toBeNull();
  expect(spreadOf(Array(20).fill(30), "moves")?.step).toBe(1);
});

test("hours and weekdays count every attempt and average the finite ones", () => {
  // 2 November 2026 is a Monday.
  const startedAt = Float64Array.from([
    at(2, 9, 0),
    at(2, 9, 1),
    at(2, 9, 2),
    at(2, 9, 3),
    at(3, 21, 0),
  ]);
  const values = Float64Array.from([10_000, 12_000, 14_000, Infinity, 9000]);
  const views = progressViews(values, startedAt, {
    kind: "time",
    now: at(4, 12),
    period: "all",
  });
  expect(views.hours?.[9]).toEqual({ count: 4, mean: 12_000 });
  // One finite solve is no mean.
  expect(views.hours?.[21]).toEqual({ count: 1, mean: null });
  expect(views.weekdays?.[0]).toEqual({ count: 4, mean: 12_000 });
  expect(views.weekdays?.[1]?.count).toBe(1);
  expect(views.periods).toEqual({ 30: 5, 90: 5, 365: 5, all: 5 });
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
  // The records and the steadiness are the whole history's whatever the period.
  expect(auto.records).toEqual(all.records);
  expect(auto.records.map(({ index }) => index)).toEqual([0, 50]);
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
  expect(views.warm?.points[0]).toEqual({ delta: 3000, sittings: 6 });
  expect(views.warm?.points[1]?.delta).toBe(1000);
  expect(views.warm?.points[5]?.delta).toBe(0);
  // Fewest Moves has no clock to read: only the spread and the records.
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
