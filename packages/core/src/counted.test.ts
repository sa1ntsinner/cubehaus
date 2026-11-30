import { expect, test } from "vitest";
import {
  countedMs,
  countedSeries,
  formatAverage,
  formatSolve,
  formatTime,
  parseTime,
  resultValue,
  type Solve,
} from "./index";

// The one rule (packages/stats/README.md): a single counts truncated at the precision on
// show (whole seconds from 10:00); averages and means are formed from those counted
// singles and rounded half up when shown (whole seconds from 10:00).

function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

test.each([
  // ms, counted at 2, shown at 2, counted at 3, shown at 3
  [9999, 9990, "9.99", 9999, "9.999"],
  [9995, 9990, "9.99", 9995, "9.995"],
  [59999, 59990, "59.99", 59999, "59.999"],
  [599999, 599990, "9:59.99", 599999, "9:59.999"],
  [600490, 600000, "10:00", 600000, "10:00"],
  [600500, 600000, "10:00", 600000, "10:00"],
  [754560, 754000, "12:34", 754000, "12:34"],
])(
  "9f1 9f2: the single %s ms counts as %s",
  (ms, two, shownTwo, three, shownThree) => {
    expect(countedMs(ms, 2)).toBe(two);
    expect(formatTime(ms, { precision: 2 })).toBe(shownTwo);
    expect(formatTime(countedMs(ms, 2), { precision: 2 })).toBe(shownTwo);
    expect(countedMs(ms, 3)).toBe(three);
    expect(formatTime(ms, { precision: 3 })).toBe(shownThree);
  },
);

test("9f1: singles are truncated before a mean is formed", () => {
  const two = countedSeries(Float64Array.of(9995, 9999), 2);
  expect(formatAverage(mean([...two]))).toBe("9.99");
  const three = countedSeries(Float64Array.of(9995, 9999), 3);
  expect(formatAverage(mean([...three]), { precision: 3 })).toBe("9.997");
});

test("9f1: an average landing exactly on x.xx5 rounds half up", () => {
  expect(formatAverage(mean([10000, 10010]))).toBe("10.01");
  expect(formatAverage(mean([10000, 10001]), { precision: 3 })).toBe("10.001");
  expect(formatAverage(mean([12340, 12350, 12340, 12350]))).toBe("12.35");
});

test("9f2: averages of 10 minutes or more round to whole seconds, half up", () => {
  expect(formatAverage(mean([600000, 601000]))).toBe("10:01");
  expect(formatAverage(mean([754000, 755000, 754000]))).toBe("12:34");
  expect(formatAverage(754560)).toBe("12:35");
  expect(formatAverage(600500, { precision: 3 })).toBe("10:01");
  // Counted singles of 10:00.49 and 10:00.50 are both 10:00.
  const counted = countedSeries(Float64Array.of(600490, 600500), 2);
  expect(formatAverage(mean([...counted]))).toBe("10:00");
});

test("a typed time counts exactly as the same time from the timer", () => {
  for (const [typed, ms] of [
    ["9.995", 9995],
    ["9.999", 9999],
    ["10:00.50", 600500],
    ["12:34.56", 754560],
  ] as const) {
    const parsed = parseTime(typed);
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.timeMs).toBe(ms);
    const solve = {
      event: "333",
      timeMs: parsed.timeMs,
      plus2: 0,
      dnf: false,
    } as Solve;
    const timed = { ...solve, input: "keyboard" } as Solve;
    expect(resultValue({ ...solve, input: "manual" })).toBe(resultValue(timed));
    expect(formatSolve(solve)).toBe(formatTime(ms));
  }
});

test("resultValue counts a time at the precision asked for, penalties first", () => {
  const solve = { event: "333", timeMs: 9995, plus2: 1, dnf: false } as Solve;
  expect(resultValue(solve)).toBe(11990);
  expect(resultValue(solve, 3)).toBe(11995);
  expect(resultValue({ ...solve, dnf: true })).toBe(Infinity);
  expect(countedMs(Infinity)).toBe(Infinity);
  expect(countedMs(NaN)).toBeNaN();
});

test("9f1: a Fewest Moves mean of exactly x.xx5 rounds up", async () => {
  const { formatMoves } = await import("./index");
  expect(formatMoves(5001 / 200, { mean: true })).toBe("25.01");
  expect(formatMoves(76 / 3, { mean: true })).toBe("25.33");
  expect(formatMoves(77 / 3, { mean: true })).toBe("25.67");
  expect(formatAverage((2001 / 200) * 1000, { precision: 2 })).toBe("10.01");
});
