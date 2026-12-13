/*
 * How much of the history the trend on Progress draws (DESIGN.md section 14): the last
 * hundred solves, the last 30 days, or all of it. The average on show is the same in
 * each; only where the line starts moves, and the average at that edge is still worked
 * out from the solves before it.
 */

export const progressRanges = ["last100", "days30", "all"] as const;
export type ProgressRange = (typeof progressRanges)[number];

/** The choice as this device last left it; not a synced setting. */
export const progressRangeKey = "cubehaus.progress.range";

const SOLVES = 100;
const DAYS = 30;
const DAY_MS = 86_400_000;
/** Up to this many solves the whole history fits the plot: it opens on all of it. */
export const ALL_UP_TO = 300;

/** The first solve at or after `at`, in a series in time order. */
function firstFrom(startedAt: ArrayLike<number>, at: number) {
  let low = 0;
  let high = startedAt.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((startedAt[mid] as number) < at) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Where each range's line starts, as an index of the series: never before `first`, the
 * first solve with an average of its own. The days count back from `now`, 24 hours each.
 */
export function rangeStarts(
  startedAt: ArrayLike<number>,
  first: number,
  now: number,
): Record<ProgressRange, number> {
  const count = startedAt.length;
  return {
    last100: Math.max(first, count - SOLVES),
    days30: Math.max(first, firstFrom(startedAt, now - DAYS * DAY_MS)),
    all: first,
  };
}

/** A range draws a line only with two averages in it. */
export const rangeOpen = (start: number, count: number) => count - start >= 2;

/** What Progress opens on with nothing chosen: a short history whole, a long one's last 100. */
export const defaultRange = (count: number): ProgressRange =>
  count <= ALL_UP_TO ? "all" : "last100";

/**
 * The range on show: the one this device chose while it has a line to draw; else the
 * default, else all of it.
 */
export function chosenRange(
  stored: string | null | undefined,
  starts: Record<ProgressRange, number>,
  count: number,
): ProgressRange {
  const kept = progressRanges.find((range) => range === stored);
  if (kept && rangeOpen(starts[kept], count)) return kept;
  const fallback = defaultRange(count);
  return rangeOpen(starts[fallback], count) ? fallback : "all";
}
