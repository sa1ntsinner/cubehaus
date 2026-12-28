/**
 * The streak, the bests, the year of practice days and the achievements, counted from a
 * person's own solves. It runs on the device, signed in or not, and gives the same
 * answer for the same solves every time: nothing here is kept that could be lost.
 */
import {
  type BestName,
  eventBests,
  practice,
  type SessionAverages,
  shownAverage,
} from "@cubehaus/stats";
import {
  backSteps,
  barriers,
  blindEvents,
  daySteps,
  type Earned,
  eventOrder,
  practiceSteps,
  shownAchievements,
  solveSteps,
  streakSteps,
  wcaEvents,
  yearSteps,
} from "./achievements";
import type { Streak } from "./streak";
import { type Bests, CAL_DAYS, type NewestBest, type Summary } from "./summary";

/**
 * One puzzle's solves on its own scrambles, oldest first. `values` as they count: milliseconds at the shown
 * precision, moves for Fewest Moves, Infinity for a DNF.
 */
export type SolveSeries = {
  event: string;
  kind: "time" | "moves" | "multi";
  values: Float64Array;
  startedAt: Float64Array;
  /** Each solve's session (`EventSolves`): an average never spans two. */
  session: ArrayLike<number>;
  /** The averages of these solves, shared with what else is worked out of them. */
  averages?: SessionAverages;
  /**
   * When every solve of it was made, those of drills too: practice counts in the days and
   * the solves, not in a best. None: the same as `startedAt`.
   */
  practised?: Float64Array;
};

export type SocialInput = {
  series: readonly SolveSeries[];
  /** Cases of each set the trainer holds as learnt (see `LEARNT_ATTEMPTS`). */
  trainer: { pll: number; oll: number };
  now: number;
};

/** A case counts as learnt once it was drilled this many times without a miss. */
export const LEARNT_ATTEMPTS = 3;
export const PLL_CASES = 21;
export const OLL_CASES = 57;

export type SocialStats = {
  streak: Streak;
  longest: number;
  earned: Earned[];
  summary: Summary;
};

const dayMs = 86_400_000;
/** The profile's columns; a mean of three has none. */
const columns: Partial<Record<BestName, "s" | "a5" | "a12" | "a100">> = {
  single: "s",
  ao5: "a5",
  ao12: "a12",
  ao100: "a100",
};

function dayKey(date: Date) {
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function socialStats(input: SocialInput): SocialStats {
  const earned: Earned[] = [];
  const today = dayKey(new Date(input.now));

  // Every practised day, with its solves, by the device's own civil days.
  const days = new Map<string, number>();
  let total = 0;
  const practised = input.series.map(
    (each) => each.practised ?? each.startedAt,
  );
  for (const startedAt of practised) {
    total += startedAt.length;
    let day = "";
    let nextDay = -Infinity;
    let dayStart = Infinity;
    for (const at of startedAt) {
      // Solves are in time order: most fall on the day of the one before.
      if (at >= nextDay || at < dayStart) {
        const date = new Date(at);
        day = dayKey(date);
        dayStart = date.setHours(0, 0, 0, 0);
        nextDay = date.setHours(24, 0, 0, 0);
      }
      days.set(day, (days.get(day) ?? 0) + 1);
    }
  }
  const sorted = [...days.keys()].sort();
  const run = practice(sorted, today);
  const current = run.currentRun;
  const streak: Streak = {
    days: current?.days ?? 0,
    today: current?.to === today,
  };

  // Habits.
  if (total >= (solveSteps[0] ?? Infinity)) {
    const all = new Float64Array(total);
    let offset = 0;
    for (const startedAt of practised) {
      all.set(startedAt, offset);
      offset += startedAt.length;
    }
    all.sort();
    for (const step of solveSteps)
      if (total >= step)
        earned.push({ id: `solves:${step}`, at: all[step - 1] ?? null });
  }
  let runDays = 0;
  let previousAt = Number.NaN;
  const streakAt = new Map<number, number>();
  const backAt = new Map<number, number>();
  const busyAt = new Map<number, number>();
  for (const day of sorted) {
    const at = Date.parse(day);
    const gap = (at - previousAt) / dayMs;
    runDays = gap === 1 ? runDays + 1 : 1;
    for (const step of streakSteps)
      if (runDays === step && !streakAt.has(step)) streakAt.set(step, at);
    for (const step of backSteps)
      if (gap >= step * 365 && !backAt.has(step)) backAt.set(step, at);
    const count = days.get(day) ?? 0;
    for (const step of daySteps)
      if (count >= step && !busyAt.has(step)) busyAt.set(step, at);
    previousAt = at;
  }
  for (const [step, at] of streakAt) earned.push({ id: `streak:${step}`, at });
  for (const step of practiceSteps) {
    const day = sorted[step - 1];
    if (day) earned.push({ id: `days:${step}`, at: Date.parse(day) });
  }
  const first = sorted[0];
  const last = sorted.at(-1);
  if (first && last)
    for (const step of yearSteps) {
      const reached = new Date(first);
      reached.setUTCFullYear(reached.getUTCFullYear() + step);
      if (reached.getTime() <= Date.parse(last))
        earned.push({ id: `years:${step}`, at: reached.getTime() });
    }
  for (const [step, at] of busyAt) earned.push({ id: `day:${step}`, at });
  for (const [step, at] of backAt) earned.push({ id: `back:${step}`, at });

  // Each puzzle: its bests, its barriers.
  const bests: Bests[] = [];
  let pb: NewestBest | null = null;
  let firstHundred = Infinity;
  const tried = new Map<string, number>();
  const ordered = [...input.series].sort(
    (a, b) => eventOrder.indexOf(a.event) - eventOrder.indexOf(b.event),
  );
  for (const { event, kind, values, startedAt, session, averages } of ordered) {
    if (values.length === 0) continue;
    tried.set(event, startedAt[0] as number);
    if (blindEvents.includes(event)) {
      const solved = values.findIndex((value) => Number.isFinite(value));
      if (solved >= 0)
        earned.push({ id: `bld:${event}`, at: startedAt[solved] ?? null });
    }
    if (kind === "multi") continue;
    const unit = kind === "moves" ? 1 : 1000;
    const steps = barriers[event] ?? [];
    const row: Bests = { e: event, s: null, a5: null, a12: null, a100: null };
    for (const { name, series, records } of eventBests(
      { values, session },
      kind,
      averages,
    )) {
      const key = columns[name];
      if (!key) continue;
      const value = (index: number) => {
        const raw = series[index] as number;
        return name === "single" ? raw : shownAverage(raw);
      };
      const newest = records.at(-1) as number;
      const best = value(newest);
      row[key] = kind === "moves" ? Math.round(best * 1000) : best;
      const at = startedAt[newest] as number;
      if (kind === "time" && at <= input.now + dayMs && (!pb || at > pb.at))
        pb = { e: event, k: key, v: best, at };
      // A barrier falls at the first record under it.
      let from = 0;
      for (const step of steps) {
        while (
          from < records.length &&
          value(records[from] as number) >= step * unit
        )
          from++;
        if (from === records.length) break;
        earned.push({
          id: `${key}:${event}:${step}`,
          at: startedAt[records[from] as number] ?? null,
        });
      }
      // The first ao100 with a value is the first record of them.
      if (name === "ao100")
        firstHundred = Math.min(
          firstHundred,
          startedAt[records[0] as number] as number,
        );
    }
    bests.push(row);
  }
  if (firstHundred < Infinity) earned.push({ id: "ao100", at: firstHundred });
  if (wcaEvents.every((event) => tried.has(event)))
    earned.push({
      id: "wca",
      at: Math.max(...wcaEvents.map((event) => tried.get(event) ?? 0)),
    });
  if (input.trainer.pll >= PLL_CASES) earned.push({ id: "pll", at: null });
  if (input.trainer.oll >= OLL_CASES) earned.push({ id: "oll", at: null });

  // A solve dated ahead of now earns nothing yet, and a moment too far off is refused by
  // the server with the whole summary. (A civil day is a day off at most.)
  const reached = (at: number | null) => at === null || at <= input.now + dayMs;
  const real = earned.filter(({ at }) => reached(at));

  // The year of days, as Progress shades them: by quarters of the days practised.
  const positive = [...days.values()].sort((a, b) => a - b);
  const thresholds = [0.25, 0.5, 0.75].map(
    (q) => positive[Math.ceil(q * positive.length) - 1] ?? 0,
  );
  const end = Date.parse(today);
  let cal = "";
  for (let back = CAL_DAYS - 1; back >= 0; back--) {
    const count =
      days.get(new Date(end - back * dayMs).toISOString().slice(0, 10)) ?? 0;
    cal +=
      count === 0
        ? "0"
        : String(
            1 + thresholds.filter((threshold) => count > threshold).length,
          );
  }

  return {
    streak,
    longest: run.longestRun?.days ?? 0,
    earned: real,
    summary: {
      v: 1,
      off: 0 - new Date(input.now).getTimezoneOffset(),
      streak: streak.days,
      last: current?.to ?? null,
      longest: run.longestRun?.days ?? 0,
      solves: total,
      cal,
      end: today,
      // The profile shows the furthest step on each ladder. Sending every
      // earlier step too can exceed the server's achievement and size limits.
      ach: shownAchievements(real).map(({ id, at }) => [
        id,
        at === null ? 0 : Math.round(at),
      ]),
      bests,
      pb,
    },
  };
}
