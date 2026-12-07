import { expect, test } from "vitest";
import {
  calendarLevel,
  calendarPage,
  formatAxisTime,
  monthAbbreviation,
  roundTicks,
  trendGeometry,
  xTicks,
  yearLayout,
  yTicks,
} from "./progress-chart";

test("y ticks use the smallest round step with at most four ticks in the domain", () => {
  expect(yTicks(11_900, 13_100)).toEqual([12_000, 12_500, 13_000]);
  expect(yTicks(0, 10_000)).toEqual([0, 5_000, 10_000]);
  expect(yTicks(300, 850)).toEqual([400, 600, 800]);
});

test("axis labels express seconds without trailing zeros and minutes with padded seconds", () => {
  expect([12_000, 12_500, 65_000].map(formatAxisTime)).toEqual([
    "12",
    "12.5",
    "1:05",
  ]);
});

test("x ticks use round solve numbers with room for labels at both widths", () => {
  expect(xTicks(100, 1100, 948, 1000)).toEqual([
    100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100,
  ]);
  expect(xTicks(100, 1100, 348, 400)).toEqual([200, 400, 600, 800, 1000]);
});

test("dense plots average the values per column and leave all-DNF columns empty", () => {
  const series = [NaN, 1000, 3000, Infinity, Infinity, 5000, Infinity];
  const plot = trendGeometry(series, 1, 55, 100);
  expect(plot?.path).toMatch(/^M40\.5 [\d.]+ h0 M42\.5 [\d.]+ h0$/);
  expect(plot?.domain).toEqual([760, 5240]);
  expect(plot?.points).toEqual([
    { x: 40.5, value: 2000 },
    null,
    { x: 42.5, value: 5000 },
  ]);
});

test("dense buckets use the same x scale as the full-resolution points", () => {
  const plot = trendGeometry([1000, 2000, 3000, 4000, 5000], 0, 55, 100);
  expect(plot?.points.map((point) => point?.value)).toEqual([1500, 3000, 4500]);
});

test("sparse plots keep every solve, with gaps and a padded flat domain", () => {
  const plot = trendGeometry([1000, Infinity, 1000], 0, 152, 100);
  expect(plot?.path).toBe("M40 44 h0 M140 44 h0");
  expect(plot?.domain).toEqual([0, 2000]);
  expect(trendGeometry([Infinity], 0, 152, 100)).toBeNull();
});

test("picking uses full resolution and the nearest finite solve, preferring the earlier in a tie", () => {
  const plot = trendGeometry(
    [NaN, 1000, 2000, Infinity, Infinity, 5000, 6000],
    1,
    55,
    100,
  );
  if (!plot) throw new Error("Missing trend");
  expect(plot.pick(plot.x(2))).toBe(2);
  expect(plot.pick(plot.x(3))).toBe(2);
  expect(plot.pick(plot.x(4))).toBe(5);
  expect(plot.pick(0)).toBe(1);
  expect(plot.pick(100)).toBe(6);
  const tie = trendGeometry([1000, Infinity, 3000], 0, 100, 100);
  expect(tie?.pick(64)).toBe(0);
});

test("calendar levels use nearest rank quartiles of positive counts", () => {
  const levels = (counts: number[]) => counts.map(calendarLevel(counts));
  expect(levels([0, 1, 2, 3, 4, 40])).toEqual([0, 1, 1, 2, 3, 4]);
  expect(levels([0, 5, 5, 5, 5])).toEqual([0, 1, 1, 1, 1]);
  expect(levels([0, 0])).toEqual([0, 0]);
});

test("the calendar is weeks from Monday that stop at today, the months named over their first week", () => {
  const days = new Map([
    ["2025-12-12", 2],
    ["2026-01-01", 5],
  ]);
  // 32 px of weekday names, then eight weeks of 16 px.
  const grid = yearLayout(days, "2026-01-03", 32 + 8 * 16);
  expect(grid.weeks).toBe(8);
  expect(grid.pitch).toBe(16);
  expect(grid.cell).toBe(14);
  expect(grid.height).toBe(20 + 7 * 16);
  expect(grid.cells[0]).toMatchObject({ day: "2025-11-10", x: 32, y: 20 });
  expect(grid.cells.at(-1)).toMatchObject({ day: "2026-01-03", count: 0 });
  expect(grid.cells.find(({ day }) => day === "2026-01-01")).toMatchObject({
    x: 32 + 7 * 16,
    y: 20 + 3 * 16,
    count: 5,
    level: 3,
  });
  // The page's first week, then each month over the week of its first day.
  expect(grid.months).toEqual([
    { month: 10, x: 32 },
    { month: 11, x: 32 + 3 * 16 },
    { month: 0, x: 32 + 7 * 16 },
  ]);
  expect(grid).toMatchObject({
    first: "2025-11-10",
    last: "2026-01-03",
    earlier: false,
    later: false,
  });
  expect(yearLayout(days, "2026-01-03", 80).cells).toEqual([]);
});

test("a wide calendar is a year of weeks, and a day is 22 px at the most", () => {
  const grid = yearLayout(new Map([["2022-06-06", 1]]), "2024-03-01", 1400);
  expect(grid.weeks).toBe(53);
  expect(grid.pitch).toBe(22);
  expect(grid.first).toBe("2023-02-27");
  expect(grid.earlier).toBe(true);
  expect(grid.months.length).toBeGreaterThanOrEqual(12);
});

test("a short history is shown whole, from its first week, four months at the least", () => {
  const months = yearLayout(new Map([["2023-06-05", 1]]), "2024-03-01", 1400);
  expect(months.weeks).toBe(39);
  expect(months.first).toBe("2023-06-05");
  expect(months.earlier).toBe(false);
  const days = yearLayout(new Map([["2024-02-28", 1]]), "2024-03-01", 1400);
  expect(days.weeks).toBe(17);
  expect(days.pitch).toBe(22);
});

test("the calendar pages back through the history and stops at its first week", () => {
  const days = new Map([
    ["2025-01-06", 1],
    ["2026-01-01", 5],
  ]);
  const width = 32 + 10 * 16;
  const now = yearLayout(days, "2026-01-03", width);
  expect(now).toMatchObject({ earlier: true, later: false });
  const before = yearLayout(
    days,
    "2026-01-03",
    width,
    calendarPage(now.last, now.weeks, -1),
  );
  expect(before).toMatchObject({
    first: "2025-08-18",
    last: "2025-10-26",
    earlier: true,
    later: true,
  });
  // Asked for a page before the history, it gives the history's first page.
  const first = yearLayout(days, "2026-01-03", width, "2020-01-01");
  expect(first).toMatchObject({
    first: "2025-01-06",
    last: "2025-03-16",
    earlier: false,
    later: true,
  });
  expect(calendarPage(before.last, before.weeks, 1)).toBe("2026-01-04");
});

test("round ticks keep to the domain and to round steps", () => {
  expect(roundTicks(0, 430, 3)).toEqual([0, 200, 400]);
  expect(roundTicks(-900, 3100, 4)).toEqual([0, 1000, 2000, 3000]);
  expect(roundTicks(5, 5)).toEqual([5]);
});

test("month names are three letters, so June and July differ in both languages", () => {
  const months = (locale: string) =>
    Array.from({ length: 12 }, (_, month) => monthAbbreviation(locale, month));
  expect(months("ru")).toEqual([
    "янв",
    "фев",
    "мар",
    "апр",
    "май",
    "июн",
    "июл",
    "авг",
    "сен",
    "окт",
    "ноя",
    "дек",
  ]);
  expect(months("en")).toEqual([
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ]);
  for (const locale of ["ru", "en", "en-GB"])
    expect(new Set(months(locale)).size).toBe(12);
});
