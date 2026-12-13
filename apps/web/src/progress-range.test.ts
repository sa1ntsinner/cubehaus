import { expect, test } from "vitest";
import {
  ALL_UP_TO,
  chosenRange,
  defaultRange,
  rangeOpen,
  rangeStarts,
  sameRange,
  shownRanges,
} from "./progress-range";

const day = 86_400_000;
const now = 1000 * day;

test("each range starts where its solves do, never before the first average", () => {
  // 400 solves, one a day, the last today.
  const startedAt = Array.from(
    { length: 400 },
    (_, i) => now - (399 - i) * day,
  );
  expect(rangeStarts(startedAt, 99, now)).toEqual({
    last100: 300,
    // 30 days back from now, to the millisecond: the solve of that moment is in.
    days30: 369,
    all: 99,
  });
  // A short history: the last 100 is all of it from the first average.
  expect(rangeStarts(startedAt.slice(0, 50), 4, now).last100).toBe(4);
  // Nothing in the last 30 days: the range starts past the end.
  expect(rangeStarts([1, 2, 3], 0, now).days30).toBe(3);
});

test("a range draws only with two averages in it", () => {
  expect(rangeOpen(98, 100)).toBe(true);
  expect(rangeOpen(99, 100)).toBe(false);
  expect(rangeOpen(100, 100)).toBe(false);
});

test("a short history opens whole, a long one on its last 100", () => {
  expect(defaultRange(ALL_UP_TO)).toBe("all");
  expect(defaultRange(ALL_UP_TO + 1)).toBe("last100");
});

test("the range on show: the one chosen while it can draw, else the default", () => {
  const starts = { last100: 7900, days30: 7999, all: 99 };
  expect(chosenRange(null, starts, 8000)).toBe("last100");
  expect(chosenRange("all", starts, 8000)).toBe("all");
  // 30 days hold one solve: no line, so the default.
  expect(chosenRange("days30", starts, 8000)).toBe("last100");
  expect(chosenRange("nonsense", starts, 8000)).toBe("last100");
  expect(chosenRange(undefined, { last100: 4, days30: 4, all: 4 }, 60)).toBe(
    "all",
  );
});

test("a range that draws the same solves as another is not offered, and stands for it", () => {
  // 60 solves in the last week: Last 100 and 30 days are All.
  const short = { last100: 4, days30: 4, all: 4 };
  expect(shownRanges(short)).toEqual(["all"]);
  expect(sameRange("last100", short)).toBe("all");
  expect(chosenRange("last100", short, 60)).toBe("all");
  // 8,000 solves, 400 of them in 30 days: all three differ.
  const long = { last100: 7900, days30: 7600, all: 99 };
  expect(shownRanges(long)).toEqual(["last100", "days30", "all"]);
  // The last 100 are the last 30 days: Last 100 goes, 30 days stays.
  const month = { last100: 7900, days30: 7900, all: 99 };
  expect(shownRanges(month)).toEqual(["days30", "all"]);
  expect(chosenRange("last100", month, 8000)).toBe("days30");
  // A range with too few solves to draw stays offered, unable.
  expect(shownRanges({ last100: 7900, days30: 7999, all: 99 })).toEqual([
    "last100",
    "days30",
    "all",
  ]);
});
