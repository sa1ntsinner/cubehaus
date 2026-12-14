import { countedMs, formatAverage } from "@cubehaus/core";
import { statOf } from "@cubehaus/stats";
import { describe, expect, it } from "vitest";
import { needFor, possibleAo5, shownAverage } from "./possible";

const ao5 = { kind: "ao", n: 5 } as const;
const mo3 = { kind: "mo", n: 3 } as const;
const DNF = Infinity;

describe("possibleAo5", () => {
  it("drops the fifth as the best, or as a DNF as the worst", () => {
    expect(possibleAo5([11000, 12000, 13000, 14000])).toEqual({
      best: 12000,
      worst: 13000,
    });
  });
  it("counts a +2 as its time with the two seconds", () => {
    // 10.00+2 counts 12.00.
    expect(possibleAo5([12000, 11000, 13000, 14000])).toEqual(
      possibleAo5([11000, 12000, 13000, 14000]),
    );
  });
  it("one DNF in: the best still a time, the worst DNF", () => {
    expect(possibleAo5([11000, 12000, DNF, 14000])).toEqual({
      best: 12330,
      worst: DNF,
    });
  });
  it("two DNFs in: both DNF", () => {
    expect(possibleAo5([11000, DNF, DNF, 14000])).toEqual({
      best: DNF,
      worst: DNF,
    });
  });
  it("rounds half up as the shown average does", () => {
    // (10.00 + 10.00 + 10.01) / 3 = 10.00333 → 10.00; (10.01 + 10.01 + 10.02) / 3 → 10.01.
    const both = possibleAo5([10000, 10000, 10010, 10020]);
    expect(both).toEqual({ best: 10000, worst: 10010 });
    // An exact half: 33.015 / 3 = 11.005 → 11.01.
    expect(possibleAo5([11000, 11005, 11010, 20000], 3)?.best).toBe(11005);
    expect(shownAverage(11005)).toBe(11010);
  });
  it("at three places keeps the thousandths", () => {
    expect(possibleAo5([11001, 12002, 13003, 14004], 3)).toEqual({
      best: 12002,
      worst: 13003,
    });
  });
  it("agrees with the shown ao5 for every last solve it names", () => {
    const four = [9870, 12030, 10910, 13520];
    const both = possibleAo5(four);
    expect(formatAverage(statOf([...four, 1], ao5))).toBe(
      formatAverage(both?.best ?? NaN),
    );
  });
  it("is nothing without exactly four in", () => {
    expect(possibleAo5([1, 2, 3])).toBeNull();
  });
});

describe("needFor", () => {
  const ok = (four: number[], target: number, precision: 2 | 3 = 2) => {
    const need = needFor(four, ao5, target, precision);
    if (need?.kind !== "time") throw new Error(`no time: ${need?.kind}`);
    // The time named makes it, the next step does not.
    const step = precision === 3 ? 1 : 10;
    expect(
      shownAverage(statOf([...four, need.ms], ao5), precision),
    ).toBeLessThan(target);
    expect(
      shownAverage(statOf([...four, need.ms + step], ao5), precision),
    ).toBeGreaterThanOrEqual(target);
    return need.ms;
  };
  it("names the slowest fifth that still makes it", () => {
    // 11.00 12.00 12.50 13.00: the fifth stands in the middle three.
    // (12.00 + 12.50 + x) / 3 under 12.00 as shown: x up to 11.48.
    expect(ok([11000, 12000, 12500, 13000], 12000)).toBe(11480);
  });
  it("counts the target as shown: an average that rounds to it is not under it", () => {
    // (11.99 + 12.00 + x) / 3 under 12.00 as shown, rounded half up.
    expect(ok([10000, 11990, 12000, 15000], 12000)).toBe(11990);
  });
  it("safe: under the target even with a DNF", () => {
    expect(needFor([10000, 10500, 11000, 11200], ao5, 12000)).toEqual({
      kind: "safe",
    });
  });
  it("out of reach: over even with the fastest fifth", () => {
    expect(needFor([12000, 12500, 13000, 14000], ao5, 12000)).toEqual({
      kind: "out",
    });
  });
  it("one DNF in: never safe, a time while the best three can make it", () => {
    expect(needFor([10000, 10500, 11000, DNF], ao5, 12000)?.kind).toBe("time");
    // The DNF dropped, the 10.00 too: (10.50 + 11.00 + x) / 3, x up to 14.48.
    expect(ok([10000, 10500, 11000, DNF], 12000)).toBe(14480);
  });
  it("two DNFs in: out of reach", () => {
    expect(needFor([10000, DNF, 11000, DNF], ao5, 12000)).toEqual({
      kind: "out",
    });
  });
  it("at three places names a thousandth", () => {
    expect(ok([11000, 12000, 12500, 13000], 12000, 3)).toBe(11498);
  });
  it("a mean of three: the third solve's time, a DNF never safe", () => {
    const need = needFor([60000, 62000], mo3, 61000);
    expect(need).toEqual({ kind: "time", ms: 60980 });
    expect(needFor([60000, DNF], mo3, 61000)).toEqual({ kind: "out" });
  });
  it("from 10:00 a single counts in whole seconds", () => {
    const need = needFor([590_000, 610_000], mo3, 610_000);
    expect(need?.kind).toBe("time");
    if (need?.kind === "time") {
      expect(need.ms % 1000).toBe(0);
      expect(countedMs(need.ms)).toBe(need.ms);
    }
  });
  it("is nothing without one short of the window or without a target", () => {
    expect(needFor([1, 2, 3], ao5, 12000)).toBeNull();
    expect(needFor([1, 2, 3, 4], ao5, 0)).toBeNull();
  });
});
