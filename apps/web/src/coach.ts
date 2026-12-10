import type { SplitPart } from "@cubehaus/core";
import type { ForecastDay } from "@cubehaus/stats";
import {
  mean,
  median,
  oneSample,
  quantileOf,
  type Test,
  trendOf,
  tTwoSided,
  twoShares,
  welch,
} from "./coach-stats";
import { dateFormat } from "./intl";

/**
 * The session analyser: what the solves of a scope say that a chart does not say by
 * itself, and only where it clears the noise. No network and no model: every finding is
 * a test on the person's own solves, counted in the worker beside the charts.
 *
 * How a finding is earned.
 * - Every time is first measured against the person's own level at that date (the
 *   median of about a month of solves, drawn as a line between months), so getting
 *   faster over the year is not mistaken for "evenings are faster".
 * - Solves of one sitting move together, so habits are tested on sittings or days, never
 *   on single solves as if each were independent.
 * - A finding needs p < 0.002 after Bonferroni's correction inside its family, and an
 *   effect of at least 1.5 % of the solve time (2 % for the solve after an event).
 *   With no real effect the page stays silent.
 */

export type CoachChart =
  | "trend"
  | "steady"
  | "spread"
  | "warm"
  | "hours"
  | "weekdays"
  | "target"
  | "splits";

type Found<Kind extends string, Data> = {
  kind: Kind;
  /** How much it matters, for the order on the page. */
  score: number;
  /** The chart of Progress that shows it. */
  chart: CoachChart | null;
} & Data;

export type CoachInsight =
  | Found<
      "hours",
      {
        /** 0 morning, 1 afternoon, 2 evening, 3 night. */
        block: 0 | 1 | 2 | 3;
        from: number;
        to: number;
        deltaMs: number;
        inMs: number;
        restMs: number;
        sittings: number;
        rest: number;
      }
    >
  | Found<
      "weekday",
      {
        /** A weekday from Monday (0–6), or 7 for the weekend against the working days. */
        day: number;
        deltaMs: number;
        inMs: number;
        restMs: number;
        days: number;
        rest: number;
      }
    >
  | Found<
      "warm",
      { solves: number; firstMs: number; meanMs: number; sittings: number }
    >
  | Found<
      "fatigue",
      { after: number; minutes: number; deltaMs: number; sittings: number }
    >
  | Found<
      "gap",
      { gap: "short" | "long"; deltaMs: number; days: number; rest: number }
    >
  | Found<"streak", { deltaMs: number; days: number; rest: number }>
  | Found<
      "after",
      {
        what: "dnf" | "plus2" | "bad" | "pb";
        deltaMs: number;
        times: number;
        /** A bad solve is one slower than this, at today's level. */
        overMs: number | null;
      }
    >
  | Found<
      "steady",
      { fromShare: number; toShare: number; sdMs: number; solves: number }
    >
  | Found<
      "pace",
      {
        perWeekMs: number;
        weeks: number;
        nowMs: number;
        barrierMs: number;
        inWeeks: number;
      }
    >
  | Found<
      "slower",
      { perWeekMs: number; weeks: number; fromMs: number; nowMs: number }
    >
  | Found<"plateau", { weeks: number; atMs: number; solves: number }>
  | Found<
      "outliers",
      {
        count: number;
        of: number;
        overMs: number;
        costMs: number;
        meanMs: number;
      }
    >
  | Found<
      "rate",
      {
        what: "dnf" | "plus2";
        from: number;
        to: number;
        latest: number;
        before: number;
        window: number;
      }
    >
  | Found<"inspection", { deltaMs: number; splitMs: number; sittings: number }>
  | Found<
      "cross",
      {
        /** What each move more in the shortest cross adds to a solve, in ms. */
        perMoveMs: number;
        /** What a move of a cross planned whole in inspection takes, in ms. */
        plannedMs: number;
        solves: number;
        /** The median inspection, and that of easy (≤ 5) and hard (≥ 7) crosses. */
        inspectionMs: number | null;
        easyMs: number | null;
        hardMs: number | null;
      }
    >
  | Found<
      "splits",
      {
        part: string;
        thenMs: number;
        nowMs: number;
        /** How the rest of the solve changed, as a share (−0.08 is 8 % faster). */
        restChange: number;
        solves: number;
      }
    >;

export type Coach = {
  /** `few`: too little to test anything; `ready`: tested, with what was found. */
  state: "few" | "ready";
  /** Finite solves and sittings of the period the habits were tested over. */
  solves: number;
  sittings: number;
  /** What a test needs at the least. */
  least: { solves: number; sittings: number };
  /** The person's level now (the median of the latest solves), for the summary. */
  levelMs: number | null;
  insights: CoachInsight[];
};

export type CoachInput = {
  /** Results in milliseconds as the timer counts them; Infinity is a DNF. */
  values: Float64Array;
  startedAt: Float64Array;
  /** The +2 penalties of each solve, when the read holds them. */
  plus2?: Float64Array | undefined;
  /** Inspection in milliseconds, under zero where none was recorded. */
  inspectionMs?: Float64Array | undefined;
  /** The parts of the solves that were timed in parts, oldest first. */
  splits?: readonly (readonly SplitPart[])[] | undefined;
  /** Daily medians of the last 90 days, as the target's estimate reads them. */
  recent?: readonly ForecastDay[] | undefined;
  /**
   * 3×3: the length of each scramble's shortest cross on the colour it was built on
   * (progress-worker.ts), NaN where the scramble could not be read.
   */
  crossLength?: Float64Array | undefined;
};

export type CoachOptions = {
  now: number;
  /** The index of the first solve of the period the habits are counted over. */
  from: number;
  timeZone?: string | undefined;
};

const DAY_MS = 86_400_000;
const SITTING_GAP_MS = 20 * 60_000;
/** A finding's p value, after the correction inside its family. */
const ALPHA = 0.002;
/** The least effect worth a line, as a share of the solve time. */
const LEAST = 0.015;
const LEAST_AFTER = 0.02;
export const COACH_LEAST = { solves: 100, sittings: 5 };
/**
 * A move of a cross planned whole in inspection, as a share of the solve: a solve is
 * about 55 turns, and a cross made from a finished plan goes nearly twice the solve's
 * mean rate, so about a hundredth of the solve (0.12 s at 12 s).
 */
const PLANNED_MOVE = 1 / 100;
/** The least cost of a cross move worth a line: well over a planned one. */
const LEAST_MOVE = 1 / 60;

const HOUR_BLOCKS = [
  [5, 12],
  [12, 17],
  [17, 22],
  [22, 5],
] as const;

/** The local hour, weekday (0 Monday) and civil day number of an instant. */
function clockOf(timeZone: string | undefined) {
  if (timeZone === undefined)
    return (at: number) => {
      const date = new Date(at);
      return {
        hour: date.getHours(),
        weekday: (date.getDay() + 6) % 7,
        day: Math.round(
          Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) /
            DAY_MS,
        ),
      };
    };
  const format = dateFormat("en-US", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    hourCycle: "h23",
    hour: "2-digit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (at: number) => {
    const parts = format.formatToParts(at);
    const part = (type: string) =>
      Number(parts.find((each) => each.type === type)?.value);
    const day = Math.round(
      Date.UTC(part("year"), part("month") - 1, part("day")) / DAY_MS,
    );
    // 1 January 1970 was a Thursday.
    return { hour: part("hour") % 24, weekday: (((day + 3) % 7) + 7) % 7, day };
  };
}

/**
 * The person's level at every solve: the median of each stretch of practice (a sixth of
 * the history, a week at the least and four at the most, sixty solves or more), joined
 * by straight lines between the stretches' middles.
 */
export function levelOf(values: Float64Array, startedAt: Float64Array) {
  const total = values.length;
  const out = new Float64Array(total).fill(NaN);
  if (!total) return out;
  const whole = (startedAt[total - 1] as number) - (startedAt[0] as number);
  const span = Math.max(7 * DAY_MS, Math.min(28 * DAY_MS, whole / 6));
  const blocks: { at: number; level: number; held: number[] }[] = [];
  const close = (held: number[], times: number) => {
    if (!held.length) return;
    const last = blocks.at(-1);
    // A short tail joins the stretch before it.
    if (last && held.length < 30) {
      const joined = last.held.concat(held);
      last.at =
        (last.at * last.held.length + times) / (last.held.length + held.length);
      last.held = joined;
      last.level = median(joined);
      return;
    }
    blocks.push({ at: times / held.length, level: median(held), held });
  };
  let held: number[] = [];
  let times = 0;
  let start = startedAt[0] as number;
  for (let i = 0; i < total; i++) {
    const at = startedAt[i] as number;
    if (held.length >= 60 && at - start >= span) {
      close(held, times);
      held = [];
      times = 0;
      start = at;
    }
    const value = values[i] as number;
    if (Number.isFinite(value)) {
      held.push(value);
      times += at;
    }
  }
  close(held, times);
  if (!blocks.length) return out;
  let block = 0;
  for (let i = 0; i < total; i++) {
    const at = startedAt[i] as number;
    while (block < blocks.length - 2 && at > (blocks[block + 1]?.at ?? 0))
      block++;
    const a = blocks[block] as (typeof blocks)[number];
    const b = blocks[block + 1];
    if (!b || b.at === a.at) {
      out[i] = a.level;
      continue;
    }
    const drawn = a.level + ((b.level - a.level) * (at - a.at)) / (b.at - a.at);
    // Past the first and the last middle the line goes on, but not far.
    const near = at < a.at ? a.level : at > b.at ? b.level : drawn;
    out[i] = Math.max(near * 0.75, Math.min(near * 1.33, drawn));
  }
  return out;
}

type Sitting = {
  from: number;
  to: number;
  finite: number;
  /** The median of the sitting's solves against the level, as a share. */
  rel: number;
  hour: number;
  weekday: number;
  day: number;
};

type Day = {
  day: number;
  weekday: number;
  rel: number;
  /** Days since the practice day before; none for the first. */
  gap: number | null;
  /** Which day in a row this is. */
  run: number;
};

const significant = (test: Test, family: number, least = LEAST) =>
  test.p * family < ALPHA && Math.abs(test.effect) >= least;

/**
 * Which of two findings of one family to say: the larger, and where a fast slot and a
 * slow one are about as large (the same fact seen from two sides), the fast one.
 */
function stronger(a: Test, b: Test) {
  const weight = (test: Test) =>
    Math.abs(test.effect) * (test.effect < 0 ? 1.5 : 1);
  return weight(a) > weight(b);
}

function finiteOf(values: Float64Array, from: number, to: number) {
  const out: number[] = [];
  for (let i = from; i < to; i++)
    if (Number.isFinite(values[i])) out.push(values[i] as number);
  return out;
}

/** The next round time under the level: sub-13 for 13.6, sub-1:05 for 1:07. */
function barrierUnder(level: number) {
  const step =
    level < 10_000
      ? 500
      : level < 60_000
        ? 1000
        : level < 120_000
          ? 5000
          : 10_000;
  let barrier = Math.floor(level / step) * step;
  // A barrier a breath away says nothing about the pace.
  if (level - barrier < step * 0.25) barrier -= step;
  return barrier;
}

/**
 * A straight line through the solves' times (as shares of the level) against the length
 * of their shortest cross, least squares on times kept within the 2.5th and 97.5th
 * percentiles, so a solve gone wrong does not lean on the line. Null when too few
 * crosses are known or their lengths hardly differ.
 */
function crossFit(
  rel: Float64Array,
  lengths: Float64Array | undefined,
  from: number,
  total: number,
) {
  if (!lengths) return null;
  const used: number[] = [];
  for (let i = from; i < total; i++)
    if (!Number.isNaN(rel[i] as number) && Number.isFinite(lengths[i]))
      used.push(i);
  if (used.length < 100) return null;
  const sorted = Float64Array.from(used, (i) => rel[i] as number).sort();
  const low = quantileOf(sorted, 0.025);
  const high = quantileOf(sorted, 0.975);
  const y = used.map((i) => Math.max(low, Math.min(high, rel[i] as number)));
  const x = used.map((i) => lengths[i] as number);
  const mx = mean(x);
  const my = mean(y);
  let sxx = 0;
  let sxy = 0;
  for (let k = 0; k < used.length; k++) {
    const dx = (x[k] as number) - mx;
    sxx += dx * dx;
    sxy += dx * ((y[k] as number) - my);
  }
  if (sxx / used.length < 0.25) return null;
  const slope = sxy / sxx;
  let squares = 0;
  for (let k = 0; k < used.length; k++)
    squares += ((y[k] as number) - my - slope * ((x[k] as number) - mx)) ** 2;
  const se = Math.sqrt(squares / (used.length - 2) / sxx);
  return {
    slope,
    p: se > 0 ? tTwoSided(slope / se, used.length - 2) : 1,
    meanLength: mx,
    lengths,
    used,
  };
}

export function coach(input: CoachInput, opts: CoachOptions): Coach {
  const { values, startedAt } = input;
  const total = values.length;
  const from = Math.max(0, Math.min(total, opts.from));
  const level = levelOf(values, startedAt);
  const rel = new Float64Array(total);
  for (let i = 0; i < total; i++) {
    const value = values[i] as number;
    rel[i] = Number.isFinite(value) ? value / (level[i] as number) - 1 : NaN;
  }

  // The sittings of the period, and its days.
  const clock = clockOf(opts.timeZone);
  const sittings: Sitting[] = [];
  let start = from;
  for (let i = from + 1; i <= total; i++) {
    if (
      i < total &&
      (startedAt[i] as number) - (startedAt[i - 1] as number) <= SITTING_GAP_MS
    )
      continue;
    const held = finiteOf(rel, start, i);
    const middle =
      ((startedAt[start] as number) + (startedAt[i - 1] as number)) / 2;
    sittings.push({
      from: start,
      to: i,
      finite: held.length,
      rel: held.length ? median(held) : NaN,
      ...clock(middle),
      // A sitting past midnight belongs to the day it began on.
      day: clock(startedAt[start] as number).day,
    });
    start = i;
  }
  const tested = sittings.filter((sitting) => sitting.finite >= 5);
  const periodFinite = finiteOf(values, from, total);
  const latest = periodFinite.slice(-300);
  const now = latest.length ? median(latest) : null;
  const base: Coach = {
    state: "few",
    solves: periodFinite.length,
    sittings: tested.length,
    least: COACH_LEAST,
    levelMs: now,
    insights: [],
  };
  if (
    now === null ||
    periodFinite.length < COACH_LEAST.solves ||
    tested.length < COACH_LEAST.sittings
  )
    return base;

  const days: Day[] = [];
  {
    let at = 0;
    while (at < sittings.length) {
      const first = sittings[at] as Sitting;
      let end = at;
      const held: number[] = [];
      while (end < sittings.length && sittings[end]?.day === first.day) {
        const sitting = sittings[end] as Sitting;
        for (const value of finiteOf(rel, sitting.from, sitting.to))
          held.push(value);
        end++;
      }
      const before = days.at(-1);
      const gap = before ? first.day - before.day : null;
      days.push({
        day: first.day,
        weekday: clock(startedAt[first.from] as number).weekday,
        rel: held.length >= 5 ? median(held) : NaN,
        gap,
        run: gap === 1 && before ? before.run + 1 : 1,
      });
      at = end;
    }
  }
  const dayRel = (pick: (day: Day) => boolean) =>
    days.filter((day) => !Number.isNaN(day.rel) && pick(day)).map((d) => d.rel);

  const found: CoachInsight[] = [];
  const ms = (share: number) => share * now;

  // 1. The time of day, on sittings.
  {
    const groups = HOUR_BLOCKS.map(([a, b]) =>
      tested.filter(({ hour }) =>
        a < b ? hour >= a && hour < b : hour >= a || hour < b,
      ),
    );
    const usable = groups.filter(
      (group) => group.length >= 8 && tested.length - group.length >= 8,
    ).length;
    let pick: { block: number; test: Test; rest: number[] } | null = null;
    for (const [block, group] of groups.entries()) {
      if (group.length < 8 || tested.length - group.length < 8) continue;
      const rest = tested.filter((each) => !group.includes(each));
      const test = welch(
        group.map((each) => each.rel),
        rest.map((each) => each.rel),
      );
      if (significant(test, usable) && (!pick || stronger(test, pick.test)))
        pick = { block, test, rest: rest.map((each) => each.rel) };
    }
    if (pick) {
      const [a, b] = HOUR_BLOCKS[pick.block] as readonly [number, number];
      const restMean = mean(pick.rest);
      found.push({
        kind: "hours",
        score: Math.abs(pick.test.effect),
        chart: "hours",
        block: pick.block as 0 | 1 | 2 | 3,
        from: a,
        to: b,
        deltaMs: ms(pick.test.effect),
        inMs: ms(1 + restMean + pick.test.effect),
        restMs: ms(1 + restMean),
        sittings: pick.test.n,
        rest: pick.rest.length,
      });
    }
  }

  // 2. The weekday, on days: each against the others, and the weekend against the rest.
  {
    const groups = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      day: weekday,
      inside: dayRel((day) => day.weekday === weekday),
      outside: dayRel((day) => day.weekday !== weekday),
    }));
    groups.push({
      day: 7,
      inside: dayRel((day) => day.weekday >= 5),
      outside: dayRel((day) => day.weekday < 5),
    });
    const usable = groups.filter(
      (group) => group.inside.length >= 6 && group.outside.length >= 6,
    );
    let pick: { group: (typeof groups)[number]; test: Test } | null = null;
    for (const group of usable) {
      const test = welch(group.inside, group.outside);
      if (
        significant(test, usable.length) &&
        (!pick || stronger(test, pick.test))
      )
        pick = { group, test };
    }
    if (pick) {
      const restMean = mean(pick.group.outside);
      found.push({
        kind: "weekday",
        score: Math.abs(pick.test.effect) * 0.6,
        chart: "weekdays",
        day: pick.group.day,
        deltaMs: ms(pick.test.effect),
        inMs: ms(1 + restMean + pick.test.effect),
        restMs: ms(1 + restMean),
        days: pick.group.inside.length,
        rest: pick.group.outside.length,
      });
    }
  }

  // 3. The warm-up: the first solves of a sitting against the sitting's own median.
  {
    const PLACES = 30;
    const sum = new Array<number>(PLACES).fill(0);
    const squares = new Array<number>(PLACES).fill(0);
    const seen = new Array<number>(PLACES).fill(0);
    const firstThree: number[] = [];
    for (const sitting of sittings) {
      if (sitting.finite < 12) continue;
      const middle = median(finiteOf(values, sitting.from, sitting.to));
      let head = 0;
      let heads = 0;
      for (
        let i = sitting.from;
        i < Math.min(sitting.to, sitting.from + PLACES);
        i++
      ) {
        const value = values[i] as number;
        if (!Number.isFinite(value)) continue;
        const delta = (value - middle) / (level[i] as number);
        const place = i - sitting.from;
        sum[place] = (sum[place] as number) + delta;
        squares[place] = (squares[place] as number) + delta * delta;
        seen[place] = (seen[place] as number) + 1;
        if (place < 3) {
          head += delta;
          heads++;
        }
      }
      if (heads) firstThree.push(head / heads);
    }
    const count = firstThree.length;
    const test = oneSample(firstThree);
    if (count >= 10 && test.effect > 0 && significant(test, 1)) {
      const least = Math.max(5, count * 0.4);
      const profile: number[] = [];
      const errors: number[] = [];
      for (let place = 0; place < PLACES; place++) {
        const n = seen[place] as number;
        if (n < least) break;
        const m = (sum[place] as number) / n;
        profile.push(m);
        errors.push(
          Math.sqrt(Math.max(0, (squares[place] as number) / n - m * m) / n),
        );
      }
      const first = profile[0] ?? 0;
      // At pace from the first place where three solves in a row are back at the
      // sitting's median: within a seventh of the first solve's gap, or within noise.
      let solves = profile.length;
      for (let place = 1; place + 2 < profile.length; place++) {
        const three = mean(profile.slice(place, place + 3));
        const noise = mean(errors.slice(place, place + 3)) / Math.sqrt(3);
        if (three <= Math.max(first * 0.15, noise)) {
          solves = place;
          break;
        }
      }
      if (first >= LEAST && solves < profile.length) {
        const cost = mean(profile.slice(0, solves));
        found.push({
          kind: "warm",
          // A cold start costs these solves in every sitting.
          score: cost * Math.min(1, solves / 12) + first * 0.25,
          chart: "warm",
          solves,
          firstMs: ms(first),
          meanMs: ms(cost),
          sittings: count,
        });
      }
    }
  }

  // 4. Fatigue: tens of solves late in a long sitting against its solves 11 to 30.
  {
    const long = sittings.filter((sitting) => sitting.to - sitting.from >= 40);
    const prime = long.map((sitting) =>
      median(finiteOf(values, sitting.from + 10, sitting.from + 30)),
    );
    const bins: {
      at: number;
      own: number[];
      tail: number[];
      mins: number[];
    }[] = [];
    for (let at = 30; at <= 320; at += 10) {
      const bin = {
        at,
        own: [] as number[],
        tail: [] as number[],
        mins: [] as number[],
      };
      for (const [index, sitting] of long.entries()) {
        const level0 = prime[index] as number;
        if (sitting.to - sitting.from < at + 10 || !(level0 > 0)) continue;
        const own = finiteOf(values, sitting.from + at, sitting.from + at + 10);
        if (own.length < 5) continue;
        bin.own.push(median(own) / level0 - 1);
        bin.tail.push(
          median(finiteOf(values, sitting.from + at, sitting.to)) / level0 - 1,
        );
        bin.mins.push(
          ((startedAt[sitting.from + at] as number) -
            (startedAt[sitting.from] as number)) /
            60_000,
        );
      }
      if (bin.own.length < 10) break;
      bins.push(bin);
    }
    for (const [index, bin] of bins.entries()) {
      const own = oneSample(bin.own);
      const tail = oneSample(bin.tail);
      const next = bins[index + 1];
      if (
        own.effect >= LEAST &&
        own.p < 0.05 &&
        tail.effect > 0 &&
        significant(tail, bins.length) &&
        (!next || mean(next.own) >= LEAST / 2)
      ) {
        found.push({
          kind: "fatigue",
          score: tail.effect,
          chart: null,
          after: bin.at,
          minutes: Math.round(median(bin.mins)),
          deltaMs: ms(tail.effect),
          sittings: bin.own.length,
        });
        break;
      }
    }
  }

  // 5. The break before a day of practice, against days that follow a day of practice.
  {
    const usual = dayRel((day) => day.gap === 1);
    const groups = [
      {
        gap: "long" as const,
        inside: dayRel((day) => day.gap !== null && day.gap >= 7),
      },
      {
        gap: "short" as const,
        inside: dayRel((day) => day.gap === 2 || day.gap === 3),
      },
    ].filter((group) => group.inside.length >= 6 && usual.length >= 10);
    for (const group of groups) {
      const test = welch(group.inside, usual);
      if (!significant(test, groups.length)) continue;
      found.push({
        kind: "gap",
        score: Math.abs(test.effect) * 0.7,
        chart: null,
        gap: group.gap,
        deltaMs: ms(test.effect),
        days: group.inside.length,
        rest: usual.length,
      });
    }
  }

  // 6. Days in a row: the fifth and later against the second to the fourth.
  {
    const late = dayRel((day) => day.run >= 5);
    const early = dayRel((day) => day.run >= 2 && day.run <= 4);
    if (late.length >= 8 && early.length >= 8) {
      const test = welch(late, early);
      if (significant(test, 1))
        found.push({
          kind: "streak",
          score: Math.abs(test.effect) * 0.6,
          chart: null,
          deltaMs: ms(test.effect),
          days: late.length,
          rest: early.length,
        });
    }
  }

  // 7. The solve after a DNF, a +2, a bad solve or a PB, against the solve before it.
  {
    const sortedRel = Float64Array.from(
      Array.from(rel.subarray(from)).filter((value) => !Number.isNaN(value)),
    ).sort();
    const bad = Math.max(0.15, quantileOf(sortedRel, 0.95));
    let best = Infinity;
    for (let i = 0; i < from; i++)
      if ((values[i] as number) < best) best = values[i] as number;
    const pairs = {
      dnf: [] as number[],
      plus2: [] as number[],
      bad: [] as number[],
      pb: [] as number[],
    };
    for (let i = from; i < total; i++) {
      const value = values[i] as number;
      const record = value < best;
      if (record) best = value;
      if (i === 0 || i + 1 >= total) continue;
      const before = rel[i - 1] as number;
      const after = rel[i + 1] as number;
      if (
        Number.isNaN(before) ||
        Number.isNaN(after) ||
        (startedAt[i] as number) - (startedAt[i - 1] as number) >
          SITTING_GAP_MS ||
        (startedAt[i + 1] as number) - (startedAt[i] as number) > SITTING_GAP_MS
      )
        continue;
      const change = after - before;
      if (value === Infinity) pairs.dnf.push(change);
      else if (input.plus2 && (input.plus2[i] as number) > 0)
        pairs.plus2.push(change);
      else if ((rel[i] as number) >= bad) pairs.bad.push(change);
      // The first hundred solves set a record every few minutes.
      if (record && i >= 100) pairs.pb.push(change);
    }
    const family = (["dnf", "plus2", "bad", "pb"] as const).filter(
      (what) => pairs[what].length >= (what === "pb" ? 15 : 30),
    );
    for (const what of family) {
      const test = oneSample(pairs[what]);
      if (!significant(test, family.length, LEAST_AFTER)) continue;
      found.push({
        kind: "after",
        score: Math.abs(test.effect) * (what === "pb" ? 0.3 : 0.6),
        chart: null,
        what,
        deltaMs: ms(test.effect),
        times: pairs[what].length,
        overMs: what === "bad" ? ms(1 + bad) : null,
      });
    }
  }

  // 8. Steadiness: the spread of fifties of solves, the latest against those before.
  {
    const finite = finiteOf(values, 0, total);
    const half = Math.min(500, Math.floor(finite.length / 100) * 50);
    if (half >= 300) {
      const shares = (list: number[]) => {
        const out: number[] = [];
        for (let at = 0; at + 50 <= list.length; at += 50) {
          const block = list.slice(at, at + 50).sort((a, b) => a - b);
          const kept = block.slice(3, 47);
          const m = mean(kept);
          let squares = 0;
          for (const value of kept) squares += (value - m) ** 2;
          out.push(Math.sqrt(squares / kept.length) / (block[25] as number));
        }
        return out;
      };
      const then = shares(finite.slice(-2 * half, -half));
      const latestShares = shares(finite.slice(-half));
      const test = welch(latestShares, then);
      const before = mean(then);
      if (test.p < ALPHA && Math.abs(test.effect) >= before * 0.1)
        found.push({
          kind: "steady",
          score: (Math.abs(test.effect) / before) * 0.08,
          chart: "steady",
          fromShare: before,
          toShare: before + test.effect,
          sdMs: ms(before + test.effect),
          solves: half,
        });
    }
  }

  // 9. The pace: a line through the daily medians of the last 90 days.
  {
    const today = Math.floor(opts.now / DAY_MS);
    const eligible = (input.recent ?? [])
      .filter((day) => day.finiteCount >= 5 && Number.isFinite(day.medianMs))
      .map((day) => ({
        x: Math.round(Date.parse(day.day) / DAY_MS),
        y: day.medianMs,
        solves: day.finiteCount,
      }))
      .filter((day) => today - day.x < 91)
      .sort((a, b) => a.x - b.x);
    const first = eligible[0];
    const last = eligible.at(-1);
    if (first && last && eligible.length >= 10 && today - last.x <= 14) {
      const span = last.x - first.x;
      const weeks = Math.round(span / 7);
      const line = trendOf(
        eligible.map((day) => day.x),
        eligible.map((day) => day.y),
      );
      const half = eligible.slice(eligible.length >> 1);
      const lately = trendOf(
        half.map((day) => day.x),
        half.map((day) => day.y),
      );
      const solves = eligible.reduce((n, day) => n + day.solves, 0);
      if (line && span >= 14 && line.p < ALPHA) {
        const perWeek = line.slope * 7;
        if (line.slope < 0 && (!lately || lately.slope < 0)) {
          const barrier = barrierUnder(line.last);
          const inWeeks = Math.ceil((line.last - barrier) / -perWeek);
          // Past half a year a straight line is no estimate.
          if (barrier > 0 && inWeeks <= 26)
            found.push({
              kind: "pace",
              score: 0.06,
              chart: "target",
              perWeekMs: perWeek,
              weeks,
              nowMs: line.last,
              barrierMs: barrier,
              inWeeks,
            });
        } else if (
          line.slope > 0 &&
          (line.slope * span) / line.last >= LEAST * 2
        )
          found.push({
            kind: "slower",
            score: 0.06,
            chart: "target",
            perWeekMs: perWeek,
            weeks,
            fromMs: line.last - line.slope * span,
            nowMs: line.last,
          });
      } else if (
        line &&
        eligible.length >= 15 &&
        span >= 42 &&
        solves >= 300 &&
        line.p > 0.2 &&
        // The whole interval of the slope moves the level by under 3 % over the weeks.
        Math.max(Math.abs(line.low), Math.abs(line.high)) * span <
          line.last * 0.03
      )
        found.push({
          kind: "plateau",
          score: 0.05,
          // The trend is the chart right over the findings.
          chart: null,
          weeks,
          atMs: line.last,
          solves,
        });
    }
  }

  // 10. What the slowest solves cost: those past the upper fence of the spread.
  if (periodFinite.length >= 200) {
    const sorted = Float64Array.from(
      Array.from(rel.subarray(from)).filter((value) => !Number.isNaN(value)),
    ).sort();
    const q1 = quantileOf(sorted, 0.25);
    const q3 = quantileOf(sorted, 0.75);
    const fence = q3 + 1.5 * (q3 - q1);
    let all = 0;
    let kept = 0;
    let count = 0;
    for (let i = from; i < total; i++) {
      const value = values[i] as number;
      if (!Number.isFinite(value)) continue;
      all += value;
      if ((rel[i] as number) > fence) count++;
      else kept += value;
    }
    const finite = periodFinite.length;
    const withAll = all / finite;
    const cost = withAll - kept / (finite - count);
    if (count / finite >= 0.02 && cost / withAll >= LEAST)
      found.push({
        kind: "outliers",
        score: (cost / withAll) * 0.9,
        chart: "spread",
        count,
        of: finite,
        overMs: ms(1 + fence),
        costMs: cost,
        meanMs: withAll,
      });
  }

  // 11. The DNF and +2 rates: the latest solves against as many before them.
  {
    const window = Math.min(500, Math.floor(total / 2));
    if (window >= 200) {
      const counted = (
        what: "dnf" | "plus2",
        hit: (index: number) => boolean,
      ) => {
        let latestHits = 0;
        let before = 0;
        for (let i = total - window; i < total; i++) if (hit(i)) latestHits++;
        for (let i = total - 2 * window; i < total - window; i++)
          if (hit(i)) before++;
        return { what, latest: latestHits, before };
      };
      const family = [counted("dnf", (i) => values[i] === Infinity)];
      const plus2 = input.plus2;
      if (plus2)
        family.push(
          counted(
            "plus2",
            (i) => (plus2[i] as number) > 0 && values[i] !== Infinity,
          ),
        );
      for (const each of family) {
        const test = twoShares(each.latest, window, each.before, window);
        if (test.p * family.length >= ALPHA || Math.abs(test.effect) < 0.01)
          continue;
        found.push({
          kind: "rate",
          score: Math.abs(test.effect) * (each.what === "dnf" ? 1.5 : 0.8),
          chart: each.what === "dnf" ? "spread" : null,
          what: each.what,
          from: each.before / window,
          to: each.latest / window,
          latest: each.latest,
          before: each.before,
          window,
        });
      }
    }
  }

  // The cross: how a solve's time follows the length of its shortest cross. Scrambles
  // are random, so single solves are fair here: the length is not chosen by the person.
  const cross = crossFit(rel, input.crossLength, from, total);
  const inspection = input.inspectionMs;

  // 14. Each move of the cross, against what a planned move takes.
  if (cross && cross.p < ALPHA && cross.slope >= LEAST_MOVE) {
    const held = (pick: (length: number) => boolean) => {
      const out: number[] = [];
      if (!inspection) return out;
      for (const i of cross.used) {
        const time = inspection[i] as number;
        if (time > 0 && pick(cross.lengths[i] as number)) out.push(time);
      }
      return out;
    };
    const all = held(() => true);
    const easy = held((length) => length <= 5);
    const hard = held((length) => length >= 7);
    found.push({
      kind: "cross",
      score: (cross.slope - PLANNED_MOVE) * 3,
      chart: null,
      perMoveMs: ms(cross.slope),
      plannedMs: ms(PLANNED_MOVE),
      solves: cross.used.length,
      inspectionMs: all.length >= 50 ? median(all) : null,
      easyMs: easy.length >= 20 && hard.length >= 20 ? median(easy) : null,
      hardMs: easy.length >= 20 && hard.length >= 20 ? median(hard) : null,
    });
  }

  // 12. Inspection: inside one sitting, the longer half against the shorter half. A
  // hard scramble takes both a longer look and a longer solve, so where the crosses are
  // known their share of the time is taken out first, and each look is measured against
  // the person's usual look at that length of cross.
  if (inspection) {
    const usual = new Map<number, number>();
    if (cross)
      for (let length = 0; length <= 8; length++) {
        const times = cross.used
          .filter((i) => cross.lengths[i] === length)
          .map((i) => inspection[i] as number)
          .filter((time) => time > 0);
        if (times.length) usual.set(length, median(times));
      }
    const gaps: number[] = [];
    const all: number[] = [];
    for (const sitting of sittings) {
      const held: { time: number; rel: number; raw: number }[] = [];
      for (let i = sitting.from; i < sitting.to; i++) {
        const time = inspection[i] as number;
        const share = rel[i] as number;
        if (!(time > 0) || Number.isNaN(share)) continue;
        if (!cross) {
          held.push({ time, rel: share, raw: time });
          continue;
        }
        const length = cross.lengths[i] as number;
        const look = usual.get(length);
        if (look === undefined) continue;
        held.push({
          time: time - look,
          rel: share - cross.slope * (length - cross.meanLength),
          raw: time,
        });
      }
      if (held.length < 10) continue;
      const split = median(held.map((each) => each.time));
      const long = held.filter((each) => each.time > split);
      const short = held.filter((each) => each.time <= split);
      if (long.length < 3 || short.length < 3) continue;
      gaps.push(
        mean(long.map((each) => each.rel)) -
          mean(short.map((each) => each.rel)),
      );
      for (const each of held) all.push(each.raw);
    }
    const test = oneSample(gaps);
    if (gaps.length >= 10 && significant(test, 1))
      found.push({
        kind: "inspection",
        score: Math.abs(test.effect) * 0.8,
        chart: null,
        deltaMs: ms(test.effect),
        splitMs: median(all),
        sittings: gaps.length,
      });
  }

  // 13. Splits: a part that stood still while the rest of the solve got faster.
  if (input.splits && input.splits.length >= 200) {
    const names = (input.splits.at(-1) ?? []).map((part) => part.name);
    const same = input.splits.filter(
      (parts) =>
        parts.length === names.length &&
        parts.every((part, index) => part.name === names[index]),
    );
    const blocks: number[][] = [];
    for (let at = 0; at + 25 <= same.length; at += 25)
      blocks.push(
        names.map((_, part) =>
          median(
            same
              .slice(at, at + 25)
              .map((parts) => parts[part]?.durationMs ?? 0),
          ),
        ),
      );
    const half = blocks.length >> 1;
    if (names.length >= 2 && half >= 4) {
      const then = blocks.slice(0, half);
      const latestBlocks = blocks.slice(-half);
      let pick: {
        part: number;
        test: Test;
        restChange: number;
      } | null = null;
      for (const [part] of names.entries()) {
        // The part against the rest of the solve, as a ratio, block by block.
        const ratio = (list: number[][]) =>
          list.map((block) => {
            const own = block[part] as number;
            const rest = block.reduce((sum, each) => sum + each, 0) - own;
            return own > 0 && rest > 0 ? Math.log(own / rest) : 0;
          });
        const restOf = (list: number[][]) =>
          mean(
            list.map(
              (block) =>
                block.reduce((sum, each) => sum + each, 0) -
                (block[part] as number),
            ),
          );
        const restChange = restOf(latestBlocks) / restOf(then) - 1;
        const test = welch(ratio(latestBlocks), ratio(then));
        if (
          restChange <= -0.03 &&
          test.effect >= 0.03 &&
          test.p * names.length < ALPHA &&
          (!pick || test.effect > pick.test.effect)
        )
          pick = { part, test, restChange };
      }
      if (pick) {
        const own = (list: number[][]) =>
          mean(list.map((block) => block[pick.part] as number));
        found.push({
          kind: "splits",
          score: pick.test.effect * 0.5,
          chart: "splits",
          part: names[pick.part] as string,
          thenMs: own(then),
          nowMs: own(latestBlocks),
          restChange: pick.restChange,
          solves: half * 50,
        });
      }
    }
  }

  found.sort((a, b) => b.score - a.score);
  return { ...base, state: "ready", insights: found };
}
