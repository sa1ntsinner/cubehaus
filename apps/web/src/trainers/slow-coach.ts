import type { TrainerAttempt } from "@cubehaus/storage";
import { formatRate, MAX_RATE, stepRate } from "./metronome";

/**
 * The slow turning coach (DESIGN.md section 14c). A run's score is the ticks it took: one
 * turn is due on each tick, so a run with no pause takes as many ticks as the solve has
 * turns, and every tick spent looking for the next piece adds one. At one rate, fewer
 * ticks is better; the figure means the same at every rate.
 */

/** Turns in a usual 3×3 solve, about. */
export const SOLVE_TURNS = 58;
/** Slow turning goes at this share of the person's own pace. */
export const SLOW_SHARE = 0.6;
/** A run within this many ticks kept to the beat: a usual solve's turns and a few lost. */
export const STEADY_TICKS = 70;
/** Runs in a row kept to the beat before the next rate is offered. */
export const STEADY_RUNS = 3;
/** The fewest timed 3×3 solves a suggestion is made from, and the most it reads. */
const FEWEST = 5;
const NEWEST = 50;

const median = (sorted: readonly number[]): number => {
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/**
 * A rate to begin at, from the person's own 3×3 results (ms, oldest first; a DNF is not a
 * number): their pace is about 58 turns over their median time, and slow turning goes at
 * about 60 % of it, on the half grid, between 1 and 6. Null with fewer than five results.
 */
export function suggestedRate(timesMs: readonly number[]): number | null {
  const timed = timesMs
    .filter((ms) => Number.isFinite(ms) && ms > 0)
    .slice(-NEWEST)
    .sort((a, b) => a - b);
  if (timed.length < FEWEST) return null;
  const pace = SOLVE_TURNS / (median(timed) / 1000);
  const rate = Math.round(pace * SLOW_SHARE * 2) / 2;
  return Math.min(6, Math.max(1, rate));
}

/** The ticks a run took: the first sounds on the release, then one each interval. */
export function ticksIn(runMs: number, rate: number): number {
  if (!(runMs >= 0) || !(rate > 0)) return 0;
  return Math.floor((runMs * rate) / 1000 + 1e-9) + 1;
}

/** A kept run as the coach reads it. */
export type Run = { rate: number; ticks: number; ms: number; at: number };

/** A stored attempt of the `tr-slow` set as a run; null if it is not one. */
export function runOf(attempt: TrainerAttempt): Run | null {
  const rate = Number(attempt.caseId);
  if (!(rate > 0) || !(attempt.execMs >= 0)) return null;
  return {
    rate,
    ticks: ticksIn(attempt.execMs, rate),
    ms: attempt.execMs,
    at: attempt.at,
  };
}

const same = (a: number, b: number) => formatRate(a) === formatRate(b);

/**
 * The next rate, offered once the last three runs were all at `rate` and each kept to the
 * beat (70 ticks or fewer); null otherwise, or at the fastest rate.
 */
export function nextRate(runs: readonly Run[], rate: number): number | null {
  if (rate >= MAX_RATE || runs.length < STEADY_RUNS) return null;
  const last = runs.slice(-STEADY_RUNS);
  const steady = last.every(
    (run) => same(run.rate, rate) && run.ticks <= STEADY_TICKS,
  );
  return steady ? stepRate(rate, 1) : null;
}

/** The newest run is the fewest ticks at its rate (an equal counts, as on the timer). */
export function isBest(runs: readonly Run[]): boolean {
  const newest = runs.at(-1);
  if (!newest) return false;
  const earlier = runs
    .slice(0, -1)
    .filter((run) => same(run.rate, newest.rate));
  return (
    earlier.length > 0 && earlier.every((run) => newest.ticks <= run.ticks)
  );
}

/** At one rate: the median ticks of the last twenty runs and the fewest ever; null under three. */
export function atRate(
  runs: readonly Run[],
  rate: number,
): { median: number; best: number; count: number } | null {
  const own = runs.filter((run) => same(run.rate, rate));
  if (own.length < 3) return null;
  const recent = own
    .slice(-20)
    .map((run) => run.ticks)
    .sort((a, b) => a - b);
  return {
    median: Math.round(median(recent)),
    best: Math.min(...own.map((run) => run.ticks)),
    count: own.length,
  };
}
