import { type Stat, statOf } from "@cubehaus/stats";

/**
 * What the last solve of an open average can still make of it (DESIGN.md section 8, the
 * average's window, and section 14e, the competition's round). The values are the solves
 * already in, as they count (`resultValue`, `countOf`: +2 added, a DNF Infinity, at the
 * precision on show); an average is compared as it is shown, rounded half up.
 */

/** An average as it is shown: rounded half up at the precision, whole seconds from 10:00. */
export function shownAverage(ms: number, precision: 2 | 3 = 2): number {
  if (!Number.isFinite(ms)) return ms;
  const unit = ms >= 600_000 ? 1000 : precision === 3 ? 1 : 10;
  return Math.round(Number((ms / unit).toPrecision(12))) * unit;
}

/**
 * The best and the worst an average of five can still come to with four solves in: the
 * fifth the fastest of all (dropped as the best) or a DNF (dropped as the worst). With two
 * DNFs in, both are DNF; with one, the worst is.
 */
export function possibleAo5(
  four: readonly number[],
  precision: 2 | 3 = 2,
): { best: number; worst: number } | null {
  if (four.length !== 4) return null;
  const ao5: Stat = { kind: "ao", n: 5 };
  return {
    best: shownAverage(statOf([...four, 0], ao5), precision),
    worst: shownAverage(statOf([...four, Infinity], ao5), precision),
  };
}

/** What the last solve needs for the average to come in under a target. */
export type Need =
  | { kind: "time"; ms: number }
  /** Under the target whatever the last solve does, a DNF included. */
  | { kind: "safe" }
  /** Over the target even with the fastest last solve. */
  | { kind: "out" };

/**
 * The slowest last solve, as it counts, that still brings an average or a mean of `stat`
 * (its other solves in) under `target` as shown. Null when the solves in are not one short
 * of the window, or the target is not a time.
 */
export function needFor(
  others: readonly number[],
  stat: Stat,
  target: number,
  precision: 2 | 3 = 2,
): Need | null {
  if (others.length !== stat.n - 1 || !(target > 0)) return null;
  const with_ = (last: number) =>
    shownAverage(statOf([...others, last], stat), precision);
  if (with_(Infinity) < target) return { kind: "safe" };
  if (with_(0) >= target) return { kind: "out" };
  // The result only grows with the last solve: the largest counted value under the line.
  const unit = precision === 3 ? 1 : 10;
  let low = 0; // under
  let high = Math.ceil((target * stat.n) / unit); // not under, in units
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (with_(middle * unit) < target) low = middle;
    else high = middle;
  }
  const ms = low * unit;
  // From 10:00 a single counts in whole seconds.
  return {
    kind: "time",
    ms: ms >= 600_000 ? Math.floor(ms / 1000) * 1000 : ms,
  };
}
