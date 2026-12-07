import { describe, expect, it } from "vitest";
import { LOG, slowAttempt } from "./log";
import {
  atRate,
  isBest,
  nextRate,
  type Run,
  runOf,
  STEADY_TICKS,
  suggestedRate,
  ticksIn,
} from "./slow-coach";

const runs = (rate: number, ...ticks: number[]): Run[] =>
  ticks.map((count, index) => ({
    rate,
    ticks: count,
    ms: ((count - 1) / rate) * 1000,
    at: index,
  }));

describe("slow turning: a rate from the person's own times", () => {
  it("is about 60 % of their pace, on the half grid", () => {
    // 20 s: 58 / 20 = 2.9 turns per second, 60 % of it 1.74, so 1.5.
    expect(suggestedRate(Array(12).fill(20_000))).toBe(1.5);
    // 12 s: 4.83, 2.9, so 3.
    expect(suggestedRate(Array(12).fill(12_000))).toBe(3);
    // 8 s: 7.25, 4.35, so 4.5.
    expect(suggestedRate(Array(12).fill(8_000))).toBe(4.5);
  });

  it("reads the median, so one slow or lucky solve does not move it", () => {
    const times = [12_000, 12_100, 11_900, 12_050, 95_000, 3_000, 12_000];
    expect(suggestedRate(times)).toBe(3);
  });

  it("stays between 1 and 6", () => {
    expect(suggestedRate(Array(8).fill(120_000))).toBe(1);
    expect(suggestedRate(Array(8).fill(3_000))).toBe(6);
  });

  it("needs five timed results; a DNF is not one", () => {
    expect(suggestedRate([12_000, 12_000, 12_000, 12_000])).toBeNull();
    expect(
      suggestedRate([12_000, 12_000, 12_000, 12_000, Number.NaN]),
    ).toBeNull();
    expect(suggestedRate([])).toBeNull();
  });

  it("reads the newest fifty", () => {
    const old = Array(60).fill(40_000);
    const recent = Array(50).fill(12_000);
    expect(suggestedRate([...old, ...recent])).toBe(3);
  });
});

describe("slow turning: ticks", () => {
  it("counts the first tick on the release, then one each interval", () => {
    expect(ticksIn(0, 3)).toBe(1);
    expect(ticksIn(332, 3)).toBe(1);
    expect(ticksIn(334, 3)).toBe(2);
    expect(ticksIn(1000, 3)).toBe(4);
    expect(ticksIn(20_000, 3)).toBe(61);
    expect(ticksIn(1000, 2.5)).toBe(3);
  });

  it("is nothing for a run that is not one", () => {
    expect(ticksIn(-5, 3)).toBe(0);
    expect(ticksIn(Number.NaN, 3)).toBe(0);
    expect(ticksIn(1000, 0)).toBe(0);
  });

  it("reads back from what is stored", () => {
    const row = slowAttempt(
      { rate: 3, scramble: "R U", runMs: 20_000, inspectionMs: 7_200 },
      1234,
    );
    expect(row.setId).toBe(LOG.slow);
    expect(row.caseId).toBe("3");
    expect(row.execMs).toBe(20_000);
    expect(row.recogMs).toBe(7_200);
    expect(row.missed).toBe(false);
    expect(runOf(row)).toEqual({ rate: 3, ticks: 61, ms: 20_000, at: 1234 });
    const long = slowAttempt(
      { rate: 2.5, scramble: "R", runMs: 40_000, inspectionMs: null },
      1,
    );
    expect(long.caseId).toBe("2.5");
    expect(long.recogMs).toBeNull();
    // 101 ticks: it did not keep to the beat.
    expect(long.missed).toBe(true);
    expect(long.grade).toBe("again");
  });
});

describe("slow turning: the next rate", () => {
  it("is offered after three runs in a row at the rate, each kept to the beat", () => {
    expect(nextRate(runs(3, 64, 66, 70), 3)).toBe(3.5);
    expect(nextRate(runs(2.5, 60, 61, 62), 2.5)).toBe(3);
  });

  it("is not offered after a run that lost the beat, or too few runs", () => {
    expect(nextRate(runs(3, 64, STEADY_TICKS + 1, 66), 3)).toBeNull();
    expect(nextRate(runs(3, 64, 66), 3)).toBeNull();
  });

  it("counts only runs at the rate in use", () => {
    expect(nextRate([...runs(2, 60, 60), ...runs(3, 60)], 3)).toBeNull();
    expect(nextRate(runs(3, 60, 60, 60), 3.5)).toBeNull();
  });

  it("stops at the fastest rate", () => {
    expect(nextRate(runs(10, 60, 60, 60), 10)).toBeNull();
  });
});

describe("slow turning: how it is going at one rate", () => {
  it("names the median of the last twenty and the fewest ever, from three runs", () => {
    expect(atRate(runs(3, 70, 64), 3)).toBeNull();
    expect(atRate(runs(3, 70, 64, 66), 3)).toEqual({
      median: 66,
      best: 64,
      count: 3,
    });
    expect(atRate([...runs(2, 50, 50, 50), ...runs(3, 70)], 3)).toBeNull();
  });

  it("marks a newest run that is the fewest ticks at its rate, an equal too", () => {
    expect(isBest(runs(3, 70, 64))).toBe(true);
    expect(isBest(runs(3, 64, 64))).toBe(true);
    expect(isBest(runs(3, 60, 64))).toBe(false);
    // The first run at a rate is no record.
    expect(isBest([...runs(2, 90), ...runs(3, 64)])).toBe(false);
    expect(isBest([])).toBe(false);
  });
});
