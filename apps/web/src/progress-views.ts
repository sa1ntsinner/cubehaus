import { welch } from "@cubehaus/coach/stats";
import type { ResultKind } from "@cubehaus/core";
import { quantile } from "@cubehaus/stats";
import { dateFormat } from "./intl";
import { HEAT_SHARE, LEAST_SPAN } from "./progress-chart";

/**
 * The views of Progress that are counted over the whole scope in the worker: how the
 * results spread, when in the day and the week they were made, how a sitting warms up
 * and how steady the solves are. Everything here is one pass
 * (or one sort) over the series, so 100,000 solves stay a few milliseconds.
 */

/** Days back from now the habits are counted over, or the whole history. */
export type ProgressPeriod = 30 | 90 | 365 | "all";
export const progressPeriods: readonly ProgressPeriod[] = [30, 90, 365, "all"];

/** One hour of the day or one weekday: its attempts, and the mean of the finite ones. */
export type ProgressSlot = { count: number; mean: number | null };

export type ProgressSpread = {
  bins: { start: number; count: number }[];
  step: number;
  /** Finite results. */
  count: number;
  dnf: number;
  /** Finite results slower than the last bar's end: past the plot, said over its end. */
  over: number;
  median: number;
  mean: number;
  /** The round barrier just under the median, and the share of results under it. */
  under: { limit: number; share: number } | null;
  /** The times its colours run between (progress-chart.ts, `heatBounds`'s shares). */
  heat: readonly [number, number];
};

export type ProgressViews = {
  period: ProgressPeriod;
  /** Attempts in each period, so one with none is not offered. */
  periods: Record<ProgressPeriod, number>;
  spread: ProgressSpread | null;
  /** 24 hours from midnight; times only. */
  hours: ProgressSlot[] | null;
  /** Seven days from Monday; times only. */
  weekdays: ProgressSlot[] | null;
  /** The hour and the weekday the solves show to be the fastest; null for none. */
  fastest: { hour: number | null; weekday: number | null };
  /**
   * A sitting's solves by their order in it, each against the sitting's median: the
   * mean difference at the first solve, the second and so on.
   */
  warm: {
    points: { delta: number; sittings: number }[];
    sittings: number;
    /** What a solve takes, which the differences are small or large against. */
    level: number;
  } | null;
  /** The standard deviation of the last `window` solves, over the solves. */
  steady: { window: number; points: { index: number; value: number }[] } | null;
};

const DAY_MS = 86_400_000;
/** A pause this long between two solves starts a new sitting. */
const SITTING_GAP_MS = 20 * 60_000;
const SITTING_LEAST = 10;
const SITTING_SHOWN = 30;
const SITTINGS_LEAST = 5;
/** A mean of fewer solves than this moves more by chance than one hour from another. */
const SLOT_LEAST = 20;
/** A slot is called the fastest from this many days with solves in it. */
const VISITS_LEAST = 5;
/** ... when it is faster than the rest by this share of a solve, */
const FASTER_LEAST = 0.015;
/**
 * ... and when the test leaves chance less than this, the choice among the slots counted
 * in. Tried on made-up histories without any difference, one sitting a day or several, the
 * form steady or swinging, with pops and without (progress-views.test.ts), an hour or a
 * weekday is then named in 0 to 4 of 100, under the 5 that are allowed.
 */
const CHANCE = 0.03;
const SPREAD_LEAST = 10;
const STEADY_POINTS = 240;

const timeSteps = [
  10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000,
  60_000, 120_000, 300_000, 600_000, 1_800_000, 3_600_000,
];
const moveSteps = [1, 2, 5, 10, 20, 50, 100];

function lowerBound(sorted: Float64Array, value: number) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((sorted[mid] as number) < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Past the upper quartile by this many times the middle half's own width a result is a
 * mishap (Tukey's far fence), whatever the number of solves.
 */
const FAR = 3;

/**
 * The spread of the finite results as bars of one round width: few bars for few solves
 * (twice the root of their number, 8 to 36), from the fastest to the 99th percentile and
 * never past the far fence, so one slow solve does not push the rest into two bars. What
 * is past the last bar is counted apart (`over`).
 */
export function spreadOf(
  values: ArrayLike<number>,
  kind: ResultKind,
): ProgressSpread | null {
  if (kind === "multi") return null;
  let dnf = 0;
  const finite: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const value = values[i] as number;
    if (value === Infinity) dnf++;
    else if (Number.isFinite(value)) finite.push(value);
  }
  const sorted = Float64Array.from(finite).sort();
  const count = sorted.length;
  if (count < SPREAD_LEAST) return null;
  const low = sorted[0] as number;
  const median = quantile(sorted, 0.5);
  const upper = quantile(sorted, 0.75);
  const half = Math.max(upper - quantile(sorted, 0.25), median * LEAST_SPAN);
  // The slowest result this side of the fence, so the plot ends where the solves do. Never
  // more than a twentieth lies past it (one solve among few): the slow months of somebody
  // who got faster are no accident.
  const slowest = sorted[
    Math.max(
      count - 1 - Math.max(1, Math.floor(count / 20)),
      lowerBound(sorted, upper + FAR * half) - 1,
    )
  ] as number;
  const high =
    count < 100 ? slowest : Math.min(slowest, quantile(sorted, 0.99));
  const most = Math.max(8, Math.min(36, Math.round(Math.sqrt(count) * 2)));
  const steps = kind === "moves" ? moveSteps : timeSteps;
  const step =
    steps.find(
      (each) => Math.floor(high / each) - Math.floor(low / each) + 1 <= most,
    ) ?? (steps.at(-1) as number);
  const first = Math.floor(low / step);
  const counts = new Array<number>(Math.floor(high / step) - first + 1).fill(0);
  let over = 0;
  let sum = 0;
  for (const value of sorted) {
    sum += value;
    const bin = Math.floor(value / step) - first;
    if (bin < counts.length) counts[bin] = (counts[bin] as number) + 1;
    else over++;
  }
  // The colours run between the same shares of the results as the trend's do.
  const heat = [
    quantile(sorted, HEAT_SHARE),
    quantile(sorted, 1 - HEAT_SHARE),
  ] as const;
  const limit = Math.floor(median / step) * step;
  const below = lowerBound(sorted, limit);
  return {
    bins: counts.map((n, index) => ({
      start: (first + index) * step,
      count: n,
    })),
    step,
    count,
    dnf,
    over,
    median,
    mean: sum / count,
    under: below > 0 ? { limit, share: below / count } : null,
    heat,
  };
}

/** The local hour (0–23) and weekday (0 Monday – 6 Sunday) of an instant. */
function clockOf(timeZone: string | undefined) {
  if (timeZone === undefined)
    return (at: number) => {
      const date = new Date(at);
      return { hour: date.getHours(), weekday: (date.getDay() + 6) % 7 };
    };
  const format = dateFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    weekday: "short",
  });
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  // A quarter of an hour shares its hour in every zone, so one format serves a sitting.
  const seen = new Map<number, { hour: number; weekday: number }>();
  return (at: number) => {
    const key = Math.floor(at / 900_000);
    let found = seen.get(key);
    if (!found) {
      const parts = format.formatToParts(at);
      found = {
        hour: Number(parts.find((part) => part.type === "hour")?.value) % 24,
        weekday: Math.max(
          0,
          names.indexOf(
            parts.find((part) => part.type === "weekday")?.value ?? "",
          ),
        ),
      };
      seen.set(key, found);
    }
    return found;
  };
}

function slots(length: number) {
  return {
    count: new Array<number>(length).fill(0),
    finite: new Array<number>(length).fill(0),
    sum: new Array<number>(length).fill(0),
  };
}

/** A slot's mean needs `SLOT_LEAST` solves, and at least a two-hundredth of all. */
function slotsOut(
  each: ReturnType<typeof slots>,
  total: number,
): ProgressSlot[] {
  const least = Math.max(SLOT_LEAST, total / 200);
  return each.count.map((count, index) => {
    const finite = each.finite[index] as number;
    return {
      count,
      mean: finite >= least ? (each.sum[index] as number) / finite : null,
    };
  });
}

/**
 * The solves made in one slot on one day, as one: a good day is one good day, however many
 * sittings it had.
 */
type Visit = { slot: number; until: number; values: number[] };

/** Adds a solve to the day's visit to its slot, or begins another once `apart` has passed. */
function visit(
  all: Visit[],
  slot: number,
  at: number,
  value: number,
  apart: number,
) {
  const last = all.at(-1);
  if (last && last.slot === slot && at - last.until < apart) {
    last.until = at;
    last.values.push(value);
  } else all.push({ slot, until: at, values: [value] });
}

/** The line of least squares through the finite results, as a value for a moment. */
function driftOf(values: ArrayLike<number>, startedAt: ArrayLike<number>) {
  let n = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) continue;
    n++;
    x += ((startedAt[i] as number) - x) / n;
    y += ((values[i] as number) - y) / n;
  }
  let across = 0;
  let along = 0;
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) continue;
    const off = (startedAt[i] as number) - x;
    across += off * off;
    along += off * ((values[i] as number) - y);
  }
  const slope = across > 0 ? along / across : 0;
  return { level: y, at: (moment: number) => slope * (moment - x) };
}

/**
 * The slot with the lowest mean, if the solves bear it out: its visits against those of
 * the others (Welch), each with the period's own rise or fall taken out, so months of
 * getting faster do not name the hour practised last.
 */
function fastestOf(
  slots: readonly ProgressSlot[],
  visits: readonly Visit[],
  level: number,
): number | null {
  let best = -1;
  let compared = 0;
  for (const [index, slot] of slots.entries()) {
    if (slot.mean === null) continue;
    compared++;
    if (best < 0 || slot.mean < (slots[best]?.mean ?? Infinity)) best = index;
  }
  if (compared < 2) return null;
  const own: number[] = [];
  const others: number[] = [];
  // The middle of each: one popped solve does not make a slow evening.
  for (const { slot, values } of visits)
    (slot === best ? own : others).push(median(values));
  if (own.length < VISITS_LEAST || others.length < VISITS_LEAST) return null;
  const { effect, p } = welch(own, others);
  return effect <= -FASTER_LEAST * level && p * compared < CHANCE ? best : null;
}

function median(list: number[]) {
  list.sort((a, b) => a - b);
  const middle = list.length >> 1;
  return list.length % 2
    ? (list[middle] as number)
    : ((list[middle - 1] as number) + (list[middle] as number)) / 2;
}

function warmOf(values: ArrayLike<number>, startedAt: ArrayLike<number>) {
  const sum = new Array<number>(SITTING_SHOWN).fill(0);
  const seen = new Array<number>(SITTING_SHOWN).fill(0);
  let sittings = 0;
  const middles: number[] = [];
  const close = (from: number, to: number) => {
    if (to - from < SITTING_LEAST) return;
    const finite: number[] = [];
    for (let i = from; i < to; i++)
      if (Number.isFinite(values[i])) finite.push(values[i] as number);
    if (finite.length < SITTING_LEAST) return;
    const middle = median(finite);
    middles.push(middle);
    sittings++;
    for (let i = from; i < Math.min(to, from + SITTING_SHOWN); i++) {
      const value = values[i] as number;
      if (!Number.isFinite(value)) continue;
      sum[i - from] = (sum[i - from] as number) + value - middle;
      seen[i - from] = (seen[i - from] as number) + 1;
    }
  };
  let from = 0;
  for (let i = 1; i <= values.length; i++) {
    if (
      i === values.length ||
      (startedAt[i] as number) - (startedAt[i - 1] as number) > SITTING_GAP_MS
    ) {
      close(from, i);
      from = i;
    }
  }
  if (sittings < SITTINGS_LEAST) return null;
  const points: { delta: number; sittings: number }[] = [];
  for (let i = 0; i < SITTING_SHOWN; i++) {
    // A place in the sitting that few sittings reached says little: stop there.
    if ((seen[i] as number) < Math.max(SITTINGS_LEAST, sittings * 0.4)) break;
    points.push({
      delta: (sum[i] as number) / (seen[i] as number),
      sittings: seen[i] as number,
    });
  }
  return points.length >= SITTING_LEAST
    ? { points, sittings, level: median(middles) }
    : null;
}

/**
 * How steady the solves are: the standard deviation of the last `window` solves once the
 * best and worst twentieth of them are set aside, as an average of 100 sets them aside
 * (one popped solve would otherwise lift the line for a hundred solves). It is counted
 * at 240 places at the most, each a sort of one window.
 */
function steadyOf(values: ArrayLike<number>) {
  const total = values.length;
  const window = total >= 400 ? 100 : 50;
  // Under two windows of solves the line is a few places long and says nothing.
  if (total < window * 2) return null;
  const trim = Math.ceil(window * 0.05);
  const spans = total - window + 1;
  const places = Math.min(STEADY_POINTS, spans);
  const points: { index: number; value: number }[] = [];
  const held = new Float64Array(window);
  for (let place = 0; place < places; place++) {
    const index =
      window -
      1 +
      (places === 1 ? 0 : Math.round((place * (spans - 1)) / (places - 1)));
    for (let i = 0; i < window; i++) {
      const value = values[index - window + 1 + i] as number;
      // A DNF is among the worst, so it is one of those set aside.
      held[i] = Number.isFinite(value) ? value : Infinity;
    }
    held.sort();
    let sum = 0;
    let squares = 0;
    let finite = 0;
    for (let i = trim; i < window - trim; i++) {
      const value = held[i] as number;
      if (value === Infinity) break;
      sum += value;
      squares += value * value;
      finite++;
    }
    if (finite < window / 2) continue;
    const mean = sum / finite;
    points.push({
      index,
      value: Math.sqrt(Math.max(0, squares / finite - mean * mean)),
    });
  }
  if (points.length < 2) return null;
  // The middle of each three: a burst of a few solves does not draw a needle.
  const smooth = points.map((point, at) => {
    const near = [points[at - 1], point, points[at + 1]]
      .filter((each) => each !== undefined)
      .map((each) => each.value)
      .sort((a, b) => a - b);
    return { index: point.index, value: near[near.length >> 1] as number };
  });
  return { window, points: smooth };
}

export function progressViews(
  values: Float64Array,
  startedAt: Float64Array,
  opts: {
    kind: ResultKind;
    now: number;
    period: ProgressPeriod | null;
    timeZone?: string | undefined;
  },
): ProgressViews {
  const total = values.length;
  const from = (period: ProgressPeriod) =>
    period === "all" ? 0 : lowerBound(startedAt, opts.now - period * DAY_MS);
  const periods = Object.fromEntries(
    progressPeriods.map((period) => [period, total - from(period)]),
  ) as Record<ProgressPeriod, number>;
  // Left alone, the habits are the last 90 days' once those hold enough and there is
  // older practice they would be lost in.
  const period =
    opts.period !== null && periods[opts.period] > 0
      ? opts.period
      : periods[90] >= 100 && periods[90] < total
        ? 90
        : "all";
  const start = from(period);
  const recent = values.subarray(start);
  const recentAt = startedAt.subarray(start);
  const timed = opts.kind === "time";

  let hours: ProgressSlot[] | null = null;
  let weekdays: ProgressSlot[] | null = null;
  let fastest: ProgressViews["fastest"] = { hour: null, weekday: null };
  if (timed && recent.length > 0) {
    const clock = clockOf(opts.timeZone);
    const byHour = slots(24);
    const byWeekday = slots(7);
    const drift = driftOf(recent, recentAt);
    const hourVisits: Visit[] = [];
    const dayVisits: Visit[] = [];
    let hour = 0;
    let weekday = 0;
    let nextHour = -Infinity;
    for (let i = 0; i < recent.length; i++) {
      const at = recentAt[i] as number;
      // Solves come in time order: the clock is read once a quarter of an hour.
      if (at >= nextHour) {
        ({ hour, weekday } = clock(at));
        nextHour = (Math.floor(at / 900_000) + 1) * 900_000;
      }
      byHour.count[hour] = (byHour.count[hour] as number) + 1;
      byWeekday.count[weekday] = (byWeekday.count[weekday] as number) + 1;
      const value = recent[i] as number;
      if (!Number.isFinite(value)) continue;
      byHour.finite[hour] = (byHour.finite[hour] as number) + 1;
      byHour.sum[hour] = (byHour.sum[hour] as number) + value;
      byWeekday.finite[weekday] = (byWeekday.finite[weekday] as number) + 1;
      byWeekday.sum[weekday] = (byWeekday.sum[weekday] as number) + value;
      const level = value - drift.at(at);
      // An hour comes again in a day at the soonest, a weekday in six.
      visit(hourVisits, hour, at, level, DAY_MS / 2);
      visit(dayVisits, weekday, at, level, DAY_MS * 2);
    }
    hours = slotsOut(byHour, recent.length);
    weekdays = slotsOut(byWeekday, recent.length);
    fastest = {
      hour: fastestOf(hours, hourVisits, drift.level),
      weekday: fastestOf(weekdays, dayVisits, drift.level),
    };
  }

  const spread = spreadOf(recent, opts.kind);
  return {
    period,
    periods,
    spread,
    hours,
    weekdays,
    fastest,
    warm: timed ? warmOf(recent, recentAt) : null,
    steady: timed ? steadyOf(values) : null,
  };
}
