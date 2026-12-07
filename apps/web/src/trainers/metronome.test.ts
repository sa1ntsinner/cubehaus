import { describe, expect, it } from "vitest";
import {
  clickSamples,
  formatRate,
  isRate,
  MAX_RATE,
  MIN_RATE,
  parseRate,
  retime,
  stepRate,
  ticksDue,
} from "./metronome";

describe("ticks to schedule", () => {
  it("schedules every tick from the next one up to the look-ahead, one interval apart", () => {
    const due = ticksDue({ next: 1, now: 1, ahead: 0.6, interval: 0.25 });
    expect(due.times).toEqual([1, 1.25, 1.5]);
    expect(due.next).toBe(1.75);
  });

  it("schedules nothing while the next tick is beyond the look-ahead", () => {
    const due = ticksDue({ next: 2, now: 1, ahead: 0.5, interval: 0.25 });
    expect(due.times).toEqual([]);
    expect(due.next).toBe(2);
  });

  it("called again, never schedules a tick twice and leaves no gap", () => {
    const first = ticksDue({ next: 0, now: 0, ahead: 0.2, interval: 0.1 });
    const second = ticksDue({
      next: first.next,
      now: 0.15,
      ahead: 0.2,
      interval: 0.1,
    });
    const all = [...first.times, ...second.times];
    expect(new Set(all).size).toBe(all.length);
    for (let i = 1; i < all.length; i++)
      expect((all[i] as number) - (all[i - 1] as number)).toBeCloseTo(0.1, 9);
  });

  it("after a stall (a busy or frozen page), skips the ticks that are past instead of playing them in a burst", () => {
    // On the beat's own grid (1, 1.5, … 3, 3.5): 3 is past by more than the tolerance.
    const due = ticksDue({ next: 1, now: 3.1, ahead: 0.2, interval: 0.5 });
    expect(due.times).toEqual([]);
    expect(due.next).toBeCloseTo(3.5, 9);
    const later = ticksDue({
      next: due.next,
      now: 3.4,
      ahead: 0.2,
      interval: 0.5,
    });
    expect(later.times.map((t) => +t.toFixed(9))).toEqual([3.5]);
  });

  it("keeps a tick that is only a little late: it plays at once", () => {
    const due = ticksDue({ next: 1, now: 1.04, ahead: 0.1, interval: 0.25 });
    expect(due.times).toEqual([1]);
  });

  it("stays on time over a long run: no drift from adding intervals", () => {
    let next = 0;
    let count = 0;
    let last = 0;
    for (let now = 0; now < 600; now += 0.025) {
      const due = ticksDue({ next, now, ahead: 0.1, interval: 1 / 3 });
      next = due.next;
      count += due.times.length;
      last = due.times.at(-1) ?? last;
    }
    expect(count).toBe(1801);
    expect(last).toBeCloseTo(600, 6);
  });
});

describe("a new rate while running", () => {
  it("drops the ticks not yet heard and goes on one new interval after the last heard", () => {
    const changed = retime({
      scheduled: [10, 10.5, 11],
      now: 10.2,
      interval: 0.25,
      guard: 0.02,
    });
    expect(changed.keep).toEqual([10]);
    expect(changed.drop).toEqual([10.5, 11]);
    expect(changed.next).toBe(10.25);
  });

  it("keeps a tick too close to cancel, and counts from it", () => {
    const changed = retime({
      scheduled: [10, 10.21],
      now: 10.2,
      interval: 0.1,
      guard: 0.02,
    });
    expect(changed.keep).toEqual([10, 10.21]);
    expect(changed.next).toBeCloseTo(10.31, 9);
  });

  it("from slow to fast, starts at once rather than in the past: no double tick, no gap longer than the old interval", () => {
    const changed = retime({
      scheduled: [10, 12],
      now: 11,
      interval: 0.1,
      guard: 0.02,
    });
    expect(changed.keep).toEqual([10]);
    expect(changed.next).toBe(11);
  });

  it("with nothing heard yet, starts now", () => {
    const changed = retime({ scheduled: [], now: 5, interval: 0.5, guard: 0 });
    expect(changed.next).toBe(5);
  });
});

describe("the rate", () => {
  it("reads a typed value with a point or a comma, rounded to a tenth and kept in range", () => {
    expect(parseRate("3")).toBe(3);
    expect(parseRate("3.5")).toBe(3.5);
    expect(parseRate(" 2,5 ")).toBe(2.5);
    expect(parseRate("3.33")).toBe(3.3);
    expect(parseRate("0.1")).toBe(MIN_RATE);
    expect(parseRate("40")).toBe(MAX_RATE);
    expect(parseRate("")).toBeNull();
    expect(parseRate("fast")).toBeNull();
    expect(parseRate("3..5")).toBeNull();
    expect(parseRate("-2")).toBeNull();
    expect(parseRate("Infinity")).toBeNull();
  });

  it("is checked as a stored setting", () => {
    expect(isRate("4")).toBe(true);
    expect(isRate("0.5")).toBe(true);
    expect(isRate("10")).toBe(true);
    expect(isRate("3.3")).toBe(true);
    expect(isRate("0.4")).toBe(false);
    expect(isRate("11")).toBe(false);
    expect(isRate("3.33")).toBe(false);
    expect(isRate("abc")).toBe(false);
  });

  it("steps by half a turn per second, onto the half grid from a value between", () => {
    expect(stepRate(3, 1)).toBe(3.5);
    expect(stepRate(3, -1)).toBe(2.5);
    expect(stepRate(3.3, 1)).toBe(3.5);
    expect(stepRate(3.3, -1)).toBe(3);
    expect(stepRate(MAX_RATE, 1)).toBe(MAX_RATE);
    expect(stepRate(MIN_RATE, -1)).toBe(MIN_RATE);
  });

  it("is written with a point and no trailing zero", () => {
    expect(formatRate(3)).toBe("3");
    expect(formatRate(3.5)).toBe("3.5");
    expect(formatRate(0.5)).toBe("0.5");
    expect(formatRate(10)).toBe("10");
  });
});

describe("the click", () => {
  it("is short, starts at once, dies away, and is the same every time", () => {
    const a = clickSamples(48_000);
    const b = clickSamples(48_000);
    expect(a).toEqual(b);
    expect(a.length / 48_000).toBeLessThanOrEqual(0.04);
    const peak = (from: number, to: number) =>
      Math.max(...Array.from(a.slice(from, to), Math.abs));
    expect(peak(0, 96)).toBeGreaterThan(0.3);
    expect(peak(a.length - 96, a.length)).toBeLessThan(0.01);
    expect(Math.max(...Array.from(a, Math.abs))).toBeLessThanOrEqual(1);
  });

  it("has no pitch: its energy is not gathered at one frequency", () => {
    const rate = 48_000;
    const a = clickSamples(rate);
    // The share of the strongest of many probe frequencies in the total is small: a tone
    // under the same envelope puts over 80 % of it into one probe.
    const power = (hz: number) => {
      let re = 0;
      let im = 0;
      for (let i = 0; i < a.length; i++) {
        const angle = (2 * Math.PI * hz * i) / rate;
        re += (a[i] as number) * Math.cos(angle);
        im += (a[i] as number) * Math.sin(angle);
      }
      return re * re + im * im;
    };
    const probes = Array.from({ length: 80 }, (_, i) => 200 + i * 150);
    const powers = probes.map(power);
    const total = powers.reduce((sum, p) => sum + p, 0);
    expect(Math.max(...powers) / total).toBeLessThan(0.25);
  });
});
