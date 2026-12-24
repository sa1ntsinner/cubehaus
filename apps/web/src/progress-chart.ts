import { bareYear, dateFormat } from "./intl";
import type { ProgressPoint } from "./progress-worker";

// The plot starts on the page's own left edge, under the headings; the axis's figures
// stand in the margin at its right. Over and under the line there is room for the value
// written on its highest and its lowest point.
const PLOT_LEFT = 0;
export const PLOT_RIGHT = 44;
const PLOT_TOP = 24;
const PLOT_BOTTOM = 44;

function roundStep(
  startPower: number,
  factors: readonly number[],
  fits: (step: number) => boolean,
) {
  for (let power = startPower; ; power++) {
    for (const factor of factors) {
      const step = factor * 10 ** power;
      if (fits(step)) return step;
    }
  }
}

function ticks(min: number, max: number, step: number) {
  const first = Math.ceil(min / step);
  const last = Math.floor(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

/**
 * Round levels for the trend's axis, at most four. Every step is a whole number of
 * `finest`, the person's precision (10 ms at two decimals), so no tick is named more
 * finely than a time is shown (2026-12-13: a 15.525 tick under a 15.53 average).
 */
export function yTicks(min: number, max: number, finest = 0) {
  const step = roundStep(
    Math.floor(Math.log10((max - min) / 5)),
    [1, 2, 2.5, 5],
    (step) =>
      (finest === 0 || Number.isInteger(Number((step / finest).toFixed(9)))) &&
      Math.floor(max / step) - Math.ceil(min / step) < 4,
  );
  return ticks(min, max, step);
}

/** The finest axis step for a precision: a hundredth of a second, or a thousandth. */
export const finestStep = (precision: 2 | 3) => (precision === 3 ? 1 : 10);

/** The least share of the median the trend's height spans (DESIGN.md section 14). */
export const LEAST_SPAN = 0.02;

/**
 * The values the trend's height runs over: the drawn line's fastest and slowest, never
 * less apart than 2 % of the median of what is drawn (centred on the data), so a
 * hundredth of a second is not drawn as a mountain; then 6 % of room above and below,
 * or `flat` when nothing gives a span at all.
 */
export function trendDomain(
  fastest: number,
  slowest: number,
  median: number,
  flat: number,
): readonly [number, number] {
  let low = fastest;
  let high = slowest;
  const least = Number.isFinite(median) ? Math.abs(median) * LEAST_SPAN : 0;
  if (high - low < least) {
    const middle = (low + high) / 2;
    low = middle - least / 2;
    high = middle + least / 2;
  }
  const pad = (high - low) * 0.06 || flat;
  return [low - pad, high + pad];
}

/** The `share` quantile of values sorted fastest first (nearest rank, linear between). */
function quantile(sorted: ArrayLike<number>, share: number): number {
  const at = (sorted.length - 1) * share;
  const below = Math.floor(at);
  const low = sorted[below] as number;
  const high = sorted[Math.min(sorted.length - 1, below + 1)] as number;
  return low + (high - low) * (at - below);
}

/** The finite values of `values` from `from` on, fastest first. */
function sortedFinite(values: ArrayLike<number>, from: number): Float64Array {
  const kept = new Float64Array(Math.max(0, values.length - from));
  let n = 0;
  for (let index = from; index < values.length; index++) {
    const value = values[index] as number;
    if (Number.isFinite(value)) kept[n++] = value;
  }
  return kept.subarray(0, n).sort();
}

/** The median of the finite values from `from` on; NaN for none. */
export function medianFrom(values: ArrayLike<number>, from: number): number {
  const sorted = sortedFinite(values, from);
  return sorted.length ? quantile(sorted, 0.5) : Number.NaN;
}

/** The share of a scope's values each end of the colours stands at (5th, 95th). */
export const HEAT_SHARE = 0.05;

/**
 * The times the chart's colours run between, the same for a scope and an average in
 * every range (2026-12-13): the 5th and the 95th percentile of all its values, a DNF left
 * out, so one slow outlier does not wash out the rest and a given time keeps its colour
 * when the range changes. Faster than the first is the fastest colour, slower than the
 * second the slowest. Null for no value.
 */
export function heatBounds(
  values: ArrayLike<number>,
  from: number,
): readonly [number, number] | null {
  const sorted = sortedFinite(values, from);
  if (sorted.length === 0) return null;
  return [quantile(sorted, HEAT_SHARE), quantile(sorted, 1 - HEAT_SHARE)];
}

export function xTicks(
  first: number,
  last: number,
  plotWidth: number,
  figureWidth: number,
) {
  if (first === last) return [first];
  const minimum = ((figureWidth < 500 ? 64 : 88) * (last - first)) / plotWidth;
  const step = roundStep(
    Math.max(0, Math.floor(Math.log10(minimum))),
    [1, 2, 5],
    (step) => step >= minimum,
  );
  return ticks(first, last, step);
}

export function formatAxisTime(ms: number): string {
  // Below the axis's zero: the real minus sign, as every signed figure on Progress.
  if (ms < 0) return `−${formatAxisTime(-ms)}`;
  const seconds = ms / 1000;
  if (seconds < 60) return String(Number(seconds.toPrecision(12)));
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

type Point = { x: number; value: number };

function decimate(
  series: ArrayLike<number>,
  first: number,
  plotWidth: number,
  x: (index: number) => number,
): (Point | null)[] {
  const count = series.length - first;
  const columns = Math.floor(plotWidth);
  if (count <= columns)
    return Array.from({ length: count }, (_, offset) => {
      const index = first + offset;
      const value = series[index] as number;
      return Number.isFinite(value) ? { x: x(index), value } : null;
    });

  return Array.from({ length: columns }, (_, column) => {
    const from = first + Math.ceil((column * (count - 1)) / plotWidth);
    const to =
      column === columns - 1
        ? series.length
        : first + Math.ceil(((column + 1) * (count - 1)) / plotWidth);
    let sum = 0;
    let finite = 0;
    for (let index = from; index < to; index++) {
      const value = series[index] as number;
      if (Number.isFinite(value)) {
        sum += value;
        finite++;
      }
    }
    return finite ? { x: PLOT_LEFT + column + 0.5, value: sum / finite } : null;
  });
}

/**
 * A run of points as one smooth line that passes through every one of them (2026-12-12):
 * a monotone cubic (Fritsch and Carlson), so the curve never rises above a peak nor dips
 * under a low that the data does not have. The figures stay exact; only the corners go.
 */
function curve(
  run: readonly Point[],
  y: (value: number) => number,
  round = (n: number) => Math.round(n * 100) / 100,
): string[] {
  const xs = run.map((point) => point.x);
  const ys = run.map((point) => y(point.value));
  const n = run.length;
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++)
    slope.push(
      ((ys[i + 1] as number) - (ys[i] as number)) /
        ((xs[i + 1] as number) - (xs[i] as number) || 1),
    );
  const tangent: number[] = [];
  for (let i = 0; i < n; i++) {
    const before = slope[i - 1];
    const after = slope[i];
    if (before === undefined || after === undefined)
      tangent.push(before ?? after ?? 0);
    else if (before * after <= 0) tangent.push(0);
    else {
      const h0 = (xs[i] as number) - (xs[i - 1] as number);
      const h1 = (xs[i + 1] as number) - (xs[i] as number);
      tangent.push(
        (3 * (h0 + h1)) / ((2 * h1 + h0) / before + (h1 + 2 * h0) / after),
      );
    }
  }
  const commands: string[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = ((xs[i + 1] as number) - (xs[i] as number)) / 3;
    commands.push(
      `C${round((xs[i] as number) + h)} ${round((ys[i] as number) + (tangent[i] as number) * h)} ${round((xs[i + 1] as number) - h)} ${round((ys[i + 1] as number) - (tangent[i + 1] as number) * h)} ${xs[i + 1]} ${ys[i + 1]}`,
    );
  }
  return commands;
}

/** The runs of points between gaps. */
function runsOf(points: readonly (Point | null)[]): Point[][] {
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (const point of points) {
    if (point) run.push(point);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

function linePath(
  points: readonly (Point | null)[],
  y: (value: number) => number,
) {
  const commands: string[] = [];
  for (const run of runsOf(points)) {
    const first = run[0] as Point;
    commands.push(`M${first.x} ${y(first.value)}`);
    if (run.length === 1) commands.push("h0");
    else commands.push(...curve(run, y));
  }
  return commands.join(" ");
}

/** The plot under a line: each run of its points closed down to `floor`. */
function areaPath(
  points: readonly (Point | null)[],
  y: (value: number) => number,
  floor: number,
) {
  const commands: string[] = [];
  for (const run of runsOf(points)) {
    const first = run[0] as Point;
    const last = run.at(-1) as Point;
    if (run.length < 2) continue;
    commands.push(`M${first.x} ${floor}`, `L${first.x} ${y(first.value)}`);
    commands.push(...curve(run, y));
    commands.push(`L${last.x} ${floor}Z`);
  }
  return commands.join(" ");
}

export function trendGeometry(
  series: ArrayLike<number>,
  first: number,
  width: number,
  height: number,
) {
  const plotWidth = width - PLOT_LEFT - PLOT_RIGHT;
  const plotHeight = height - PLOT_TOP - PLOT_BOTTOM;
  if (plotWidth < 1 || plotHeight < 1) return null;

  const finite: number[] = [];
  let fastest = Infinity;
  let slowest = -Infinity;
  for (let index = first; index < series.length; index++) {
    const value = series[index] as number;
    if (Number.isFinite(value)) {
      finite.push(index);
      fastest = Math.min(fastest, value);
      slowest = Math.max(slowest, value);
    }
  }
  const firstFinite = finite[0];
  const lastFinite = finite.at(-1);
  if (firstFinite === undefined || lastFinite === undefined) return null;

  const pad = (slowest - fastest) * 0.06 || 1000;
  const domain = [fastest - pad, slowest + pad] as const;
  const last = series.length - 1;
  const columns = Math.floor(plotWidth);
  const x = (index: number) =>
    PLOT_LEFT +
    (first === last
      ? plotWidth / 2
      : ((index - first) * plotWidth) / (last - first));
  const y = (value: number) =>
    PLOT_TOP + ((domain[1] - value) * plotHeight) / (domain[1] - domain[0]);

  function pick(px: number) {
    const index = Math.min(
      last,
      Math.max(
        first,
        first + Math.round(((px - PLOT_LEFT) * (last - first)) / plotWidth),
      ),
    );
    if (Number.isFinite(series[index])) return index;
    let low = 0;
    let high = finite.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if ((finite[mid] as number) < index) low = mid + 1;
      else high = mid;
    }
    const next = finite[low] as number;
    const previous = finite[low - 1];
    return previous !== undefined && index - previous <= Math.abs(next - index)
      ? previous
      : next;
  }

  const points = decimate(series, first, plotWidth, x);
  return {
    left: PLOT_LEFT,
    right: width - PLOT_RIGHT,
    top: PLOT_TOP,
    bottom: height - PLOT_BOTTOM,
    stepX:
      series.length - first <= columns
        ? plotWidth / Math.max(1, last - first)
        : 1,
    domain,
    fastest,
    slowest,
    firstFinite,
    lastFinite,
    points,
    path: linePath(points, y),
    x,
    y,
    pick,
  };
}

/** Geometry from the bucket extrema, with x in original solve indices. */
export function sampledTrendGeometry(
  samples: readonly (ProgressPoint | null)[],
  first: number,
  count: number,
  width: number,
  height: number,
  equalPadding: number,
  /** The median of what is drawn: the height never spans less than 2 % of it. */
  median = Number.NaN,
  /** The target: the plot reaches out to it while it is no further than its own height. */
  goal: number | null = null,
) {
  const left = PLOT_LEFT;
  const right = width - PLOT_RIGHT;
  const top = PLOT_TOP;
  const bottom = height - PLOT_BOTTOM;
  const plotWidth = right - left;
  if (plotWidth < 1 || bottom <= top) return null;
  let fastest = Infinity;
  let slowest = -Infinity;
  for (const sample of samples) {
    if (sample) {
      fastest = Math.min(fastest, sample.value);
      slowest = Math.max(slowest, sample.value);
    }
  }
  if (!Number.isFinite(fastest)) return null;
  let domain = trendDomain(fastest, slowest, median, equalPadding);
  if (goal !== null) {
    const [low, high] = domain;
    const pad = (high - low) * 0.1;
    if (goal <= low && low - goal <= high - low) domain = [goal - pad, high];
    else if (goal >= high && goal - high <= high - low)
      domain = [low, goal + pad];
  }
  const last = count - 1;
  const span = last - first;
  const x = (index: number) =>
    left + (span === 0 ? plotWidth / 2 : ((index - first) * plotWidth) / span);
  const y = (value: number) =>
    top + ((domain[1] - value) * (bottom - top)) / (domain[1] - domain[0]);
  const pick = (pixel: number) =>
    Math.min(
      last,
      Math.max(first, first + Math.round(((pixel - left) * span) / plotWidth)),
    );
  const points = samples.map((sample) =>
    sample ? { x: x(sample.index), value: sample.value } : null,
  );
  return {
    left,
    right,
    top,
    bottom,
    fastest,
    slowest,
    domain,
    x,
    y,
    pick,
    stepX: Math.max(1, plotWidth / Math.max(1, span)),
    path: linePath(points, y),
    fill: areaPath(points, y, bottom),
    /** Each point alone, a dot: singles too many for a line to be read (`h0` round caps). */
    dots: points
      .map((point) =>
        point
          ? `M${Math.round(point.x * 10) / 10} ${Math.round(y(point.value) * 10) / 10}h0`
          : "",
      )
      .join(""),
  };
}

export function calendarLevel(counts: Iterable<number>) {
  const positive = [...counts]
    .filter((count) => count > 0)
    .sort((a, b) => a - b);
  const thresholds = [0.25, 0.5, 0.75].map(
    (q) => positive[Math.ceil(q * positive.length) - 1] ?? 0,
  );
  return (count: number) =>
    count === 0
      ? 0
      : 1 + thresholds.filter((threshold) => count > threshold).length;
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** The room over the days for the months' names, and left of them for the weekdays'. */
export const CALENDAR_HEADER = 20;
export const CALENDAR_GUTTER = 32;
/** A day is never drawn smaller than this, nor larger than `CALENDAR_MOST`. */
const CALENDAR_LEAST = 16;
const CALENDAR_MOST = 28;
const CALENDAR_WEEKS = 53;
/** The fewest weeks a short history is shown over. */
const CALENDAR_SHORT = 17;
// Three letters of the 12 px mono and a clear gap between two months' names.
const MONTH_NAME_ROOM = 30;

/** A month's name in three letters (`Jun`, `июн`): one letter would make June and July
 * the same `J` or `И`. */
export function monthAbbreviation(locale: string, month: number): string {
  return dateFormat(locale, { month: "short" })
    .format(new Date(2000, month, 1))
    .replace(/\./g, "")
    .slice(0, 3);
}

/** The months from one day to another, the year once where both share it: `Jul – Nov 2026`. */
export function monthSpan(from: string, to: string, locale: string): string {
  const month = (day: string, year: boolean) =>
    bareYear(
      dateFormat(locale, {
        month: "short",
        year: year ? "numeric" : undefined,
        timeZone: "UTC",
      }).format(Date.parse(day)),
    );
  return `${month(from, from.slice(0, 4) !== to.slice(0, 4))} – ${month(to, true)}`;
}

function monday(at: number) {
  return at - ((new Date(at).getUTCDay() + 6) % 7) * DAY_MS;
}

const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

function firstDay(days: ReadonlyMap<string, number>, today: string) {
  let first = "";
  for (const day of days.keys()) {
    if (day <= today && (!first || day < first)) first = day;
  }
  return first;
}

/**
 * The days as weeks from Monday, a column a week: a year of them where the width holds a
 * year at 16 px a day, else as many weeks as fit, ending with the week of `last` (today
 * unless an earlier page is asked for). The months are named over their first week and
 * the days never run past today.
 */
export function yearLayout(
  days: ReadonlyMap<string, number>,
  today: string,
  width: number,
  last = today,
) {
  const cells: {
    day: string;
    count: number;
    level: number;
    x: number;
    y: number;
  }[] = [];
  const months: { month: number; x: number }[] = [];
  const room = width - CALENDAR_GUTTER;
  const todayAt = Date.parse(today);
  const history = firstDay(days, today);
  // A short history is shown whole at the largest size, not lost in a year of empty
  // days: from its first week (four months at the least) to today.
  const span = history
    ? Math.round((monday(todayAt) - monday(Date.parse(history))) / WEEK_MS) + 1
    : 1;
  const weeks = Math.min(
    CALENDAR_WEEKS,
    Math.floor(room / CALENDAR_LEAST),
    Math.max(CALENDAR_SHORT, span),
  );
  const empty = {
    cells,
    months,
    cell: 0,
    pitch: 0,
    weeks: 0,
    height: 0,
    first: today,
    last: today,
    earlier: false,
    later: false,
  };
  if (weeks < 4) return empty;
  const pitch = Math.min(CALENDAR_MOST, Math.floor(room / weeks));
  // The page never ends after this week, nor before the first full page of the history.
  const oldest = history
    ? monday(Date.parse(history)) + (weeks - 1) * WEEK_MS
    : monday(todayAt);
  const lastMonday = Math.min(
    monday(todayAt),
    Math.max(monday(Date.parse(last > today ? today : last)), oldest),
  );
  const start = lastMonday - (weeks - 1) * WEEK_MS;
  const end = Math.min(todayAt, lastMonday + 6 * DAY_MS);
  const level = calendarLevel(
    Array.from(days, ([day, count]) => (day <= today ? count : 0)),
  );
  for (let at = start; at <= end; at += DAY_MS) {
    const day = dayOf(at);
    const offset = (at - start) / DAY_MS;
    const x = CALENDAR_GUTTER + Math.floor(offset / 7) * pitch;
    const count = days.get(day) ?? 0;
    cells.push({
      day,
      count,
      level: level(count),
      x,
      y: CALENDAR_HEADER + (offset % 7) * pitch,
    });
    // A month is named over the week its first day falls in; the page's first week too
    // when the next name leaves it room.
    if (at !== start && !day.endsWith("-01")) continue;
    const previous = months.at(-1);
    if (previous && x - previous.x < MONTH_NAME_ROOM) {
      if (months.length > 1) continue;
      months.pop();
    }
    months.push({ month: Number(day.slice(5, 7)) - 1, x });
  }
  return {
    cells,
    months,
    cell: pitch - 2,
    pitch,
    weeks,
    height: CALENDAR_HEADER + 7 * pitch,
    first: dayOf(start),
    last: dayOf(end),
    earlier: history !== "" && history < dayOf(start),
    later: lastMonday < monday(todayAt),
  };
}

/** The last day of the page before (`by` −1) or after (`by` 1) the one that ends on `last`. */
export function calendarPage(last: string, weeks: number, by: -1 | 1) {
  return dayOf(monday(Date.parse(last)) + by * weeks * WEEK_MS + 6 * DAY_MS);
}

/**
 * Round ticks for an axis from `min` to `max`, `most` of them at the most, on steps of
 * 1, 2, 2.5 or 5 times a power of ten.
 */
export function roundTicks(min: number, max: number, most = 4) {
  if (!(max > min)) return [min];
  const step = roundStep(
    Math.floor(Math.log10((max - min) / (most + 1))),
    [1, 2, 2.5, 5],
    (each) => Math.floor(max / each) - Math.ceil(min / each) < most,
  );
  return ticks(min, max, step);
}
