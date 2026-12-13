import { expect, test } from "vitest";
import { roundTicks } from "./round-axis";

const day = (d: number, h = 12) => Date.UTC(2026, 11, d, h);
const label = (at: number) => String(new Date(at).getUTCDate());

test("rounds of one day share no date: a date only where the day changes", () => {
  const ats = [day(11, 10), day(11, 11), day(11, 12), day(13, 9), day(13, 10)];
  expect(roundTicks(ats, label, 4, "UTC")).toEqual([
    { at: 0, label: "11" },
    { at: 3, label: "13" },
  ]);
});

test("many days keep at most the asked number of dates, evenly", () => {
  const ats = Array.from({ length: 10 }, (_, i) => day(i + 1));
  const ticks = roundTicks(ats, label, 4, "UTC");
  expect(ticks.length).toBeLessThanOrEqual(4);
  expect(ticks[0]).toEqual({ at: 0, label: "1" });
});
