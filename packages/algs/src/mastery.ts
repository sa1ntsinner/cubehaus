import { type AttemptLike, isTimed, median, SLOW, WEAK } from "./schedule";

/**
 * Whether a case has been drilled enough: today, and for good. One rule, plain enough to
 * say in a sentence, read from the attempts already kept (their times, misses and dates)
 * and the card's due date; nothing else is stored. The same history gives the same
 * verdict: no clock is read but the attempts' own and `now`.
 *
 * A clean attempt is one not missed and not slow: its execution at most 1.25 times the
 * case's own median (the last 12 clean attempts), and its recognition, where timed, at
 * most 1.5 times the case's own. While a case has fewer than three clean attempts it has
 * no median yet and every attempt not missed is clean.
 *
 * Enough for today: `target` clean attempts today, counted over the last `target + 1`
 * attempts of today, the latest one clean and none of them missed. So one slow attempt
 * among good ones costs one more repetition, and a miss starts the count again.
 *
 * `target` follows the algorithm's length, since a short one is in the fingers sooner:
 * 3 up to 8 turns, 4 up to 13, 5 above; two more while the case is new (drilled on fewer
 * than three days), and 2 for a mastered case that the schedule has brought back.
 *
 * Mastered: enough on three separate days at least a week apart from first to last, no
 * miss among the last ten attempts, the last five clean attempts not slower than the
 * twelve before them by more than a quarter, and the case not slow against the set
 * (its median at most 1.25 times the median of the set's medians). A mastered case
 * whose card is not due is done for today untouched: the spaced-repetition schedule
 * decides when it is seen again. A case that had its three days and then fails one of
 * the other conditions is slipping, and is drilled as a case being learned.
 */
export const DAY = 86_400_000;
const WINDOW = 12;
/** Days a case must be enough on, and the days from the first of them to the last. */
export const MASTER_DAYS = 3;
export const MASTER_SPAN = 7;
const NO_MISS = 10;

export type Verdict = "new" | "learning" | "today" | "mastered" | "slipping";

export type Reason =
  | { kind: "new" }
  /** `clean` of `target` clean attempts today; `missed`: a miss today set it back. */
  | { kind: "count"; clean: number; target: number; missed: boolean }
  /** Enough today; `days` of the three such days mastery asks for. */
  | { kind: "today"; target: number; days: number; span: number }
  | { kind: "mastered"; days: number; span: number; due: boolean }
  | { kind: "missed"; misses: number }
  | { kind: "slower"; ratio: number }
  | { kind: "slow-in-set"; ratio: number };

export type Trend = "faster" | "steady" | "slower";

export type Mastery = {
  caseId: string;
  verdict: Verdict;
  /** Nothing more to do today. */
  done: boolean;
  reason: Reason;
  /** Clean attempts counted today, and how many are asked. */
  clean: number;
  target: number;
  today: number;
  all: number;
  /** Over the last 12 clean attempts; null with none. */
  medianMs: number | null;
  bestMs: number | null;
  /** Median recognition where it was timed; null where it was not. */
  recogMs: number | null;
  /** The share of clean attempts among the last 12, 0 to 1; null with none. */
  cleanRate: number | null;
  trend: Trend | null;
  /** How far from mastered, for sorting: 0 mastered … 4 new. */
  rank: number;
};

export function targetFor(turns: number, fresh: boolean): number {
  return (turns <= 8 ? 3 : turns <= 13 ? 4 : 5) + (fresh ? 2 : 0);
}

/** Local calendar dates numbered without the changing length of a local day. */
function calendarDay(at: number): number {
  const date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
}

/** Which attempts are clean, in order: each judged against the case's own usual times. */
export function cleanFlags(attempts: readonly AttemptLike[]): boolean[] {
  const good = attempts.filter(isTimed);
  const exec =
    good.length < 3 ? null : median(good.slice(-WINDOW).map((a) => a.execMs));
  const timed = good
    .map((a) => a.recogMs)
    .filter((ms): ms is number => ms != null);
  const recog = timed.length < 3 ? null : median(timed.slice(-WINDOW));
  return attempts.map(
    (a) =>
      !a.missed &&
      (exec === null || a.execMs <= exec * WEAK) &&
      (recog === null || a.recogMs == null || a.recogMs <= recog * SLOW),
  );
}

/**
 * A case's usual time: the median of its last twelve clean attempts, the one figure
 * wherever a case's time is said (Results, its page); null with none.
 */
export function usualMs(
  attempts: readonly AttemptLike[],
  caseId: string,
): number | null {
  const own = attempts
    .filter((a) => a.caseId === caseId)
    .sort((a, b) => a.at - b.at);
  const flags = cleanFlags(own);
  return median(
    own
      .filter((a, i) => flags[i] && isTimed(a))
      .slice(-WINDOW)
      .map((a) => a.execMs),
  );
}

/** Clean attempts counted at the end of one day's attempts, toward `target`. */
function counted(
  day: readonly { missed: boolean; clean: boolean }[],
  target: number,
): { clean: number; missed: boolean; enough: boolean } {
  const lastMiss = day.findLastIndex((a) => a.missed);
  const since = day.slice(Math.max(lastMiss + 1, day.length - target - 1));
  const clean = since.filter((a) => a.clean).length;
  return {
    clean: Math.min(clean, target),
    missed: lastMiss >= 0,
    enough: clean >= target && since.at(-1)?.clean === true,
  };
}

export function masteryOf(input: {
  caseId: string;
  /** Every attempt kept; the case's own are picked out. */
  attempts: readonly AttemptLike[];
  /** The chosen algorithm's length in turns. */
  turns: number;
  /** The median of the set's case medians, or null while fewer than three have one. */
  setMedian: number | null;
  /** When the case's card is due, or null without a card (not among the person's). */
  dueAt: number | null;
  now: number;
  /** The start of today, local time. */
  dayStart: number;
}): Mastery {
  const { caseId, turns, setMedian, dueAt, now, dayStart } = input;
  const own = input.attempts
    .filter((a) => a.caseId === caseId)
    .sort((a, b) => a.at - b.at);
  const flags = cleanFlags(own);
  const marked = own.map((a, i) => ({
    missed: a.missed,
    clean: flags[i] as boolean,
    execMs: a.execMs,
    day: calendarDay(a.at),
  }));
  const today = calendarDay(dayStart);
  const byDay = new Map<number, (typeof marked)[number][]>();
  for (const attempt of marked) {
    const sameDay = byDay.get(attempt.day);
    if (sameDay) sameDay.push(attempt);
    else byDay.set(attempt.day, [attempt]);
  }
  const todays = byDay.get(today) ?? [];
  const cleanOnes = marked.filter((a) => a.clean && isTimed(a));
  const recent = cleanOnes.slice(-WINDOW).map((a) => a.execMs);
  const medianMs = median(recent);
  const timed = own
    .filter((a, i) => flags[i] && a.recogMs != null)
    .slice(-WINDOW)
    .map((a) => a.recogMs as number);
  const last = marked.slice(-WINDOW);
  const five = cleanOnes.slice(-5).map((a) => a.execMs);
  const before = cleanOnes.slice(-5 - WINDOW, -5).map((a) => a.execMs);
  const drift =
    five.length === 5 && before.length >= 5
      ? (median(five) as number) / (median(before) as number)
      : null;
  const figures = {
    caseId,
    today: todays.length,
    all: own.length,
    medianMs,
    bestMs: cleanOnes.reduce<number | null>(
      (best, a) => (best === null ? a.execMs : Math.min(best, a.execMs)),
      null,
    ),
    recogMs: median(timed),
    cleanRate: last.length
      ? last.filter((a) => a.clean).length / last.length
      : null,
    trend:
      drift === null
        ? null
        : drift < 0.95
          ? ("faster" as const)
          : drift > 1.05
            ? ("slower" as const)
            : ("steady" as const),
  };
  if (own.length === 0)
    return {
      ...figures,
      verdict: "new",
      done: false,
      reason: { kind: "new" },
      clean: 0,
      target: targetFor(turns, true),
      rank: 4,
    };

  // The days it was enough on, each judged by the rule of a case being learned.
  const fresh =
    [...byDay.keys()].filter((day) => day < today).length < MASTER_DAYS;
  const learning = targetFor(turns, false);
  const enoughDays = [...byDay]
    .filter(
      ([day, attempts]) => day <= today && counted(attempts, learning).enough,
    )
    .map(([day]) => day);
  const span =
    enoughDays.length > 0
      ? (enoughDays.at(-1) as number) - (enoughDays[0] as number)
      : 0;
  const earned = enoughDays.length >= MASTER_DAYS && span >= MASTER_SPAN;
  const misses = marked.slice(-NO_MISS).filter((a) => a.missed).length;
  const inSet =
    setMedian !== null && medianMs !== null ? medianMs / setMedian : null;
  const fault: Reason | null =
    misses > 0
      ? { kind: "missed", misses }
      : drift !== null && drift > WEAK
        ? { kind: "slower", ratio: drift }
        : inSet !== null && inSet > WEAK
          ? { kind: "slow-in-set", ratio: inSet }
          : null;

  if (earned && !fault) {
    const due = dueAt !== null && dueAt <= now;
    const target = 2;
    const count = counted(todays, target);
    return {
      ...figures,
      verdict: "mastered",
      done: !due || count.enough,
      reason: { kind: "mastered", days: enoughDays.length, span, due },
      clean: count.clean,
      target,
      rank: 0,
    };
  }
  const target = targetFor(turns, fresh);
  const count = counted(todays, target);
  if (earned && fault)
    return {
      ...figures,
      verdict: "slipping",
      done: count.enough,
      reason: fault,
      clean: count.clean,
      target,
      rank: 3,
    };
  return {
    ...figures,
    verdict: count.enough ? "today" : "learning",
    done: count.enough,
    reason: count.enough
      ? { kind: "today", target, days: enoughDays.length, span }
      : { kind: "count", clean: count.clean, target, missed: count.missed },
    clean: count.clean,
    target,
    rank: count.enough ? 1 : 2,
  };
}

/** The cases of a pool that still want drilling today, and how many are done. */
export function poolToday(masteries: readonly Mastery[]): {
  left: string[];
  done: number;
  of: number;
} {
  const left = masteries.filter((m) => !m.done).map((m) => m.caseId);
  return { left, done: masteries.length - left.length, of: masteries.length };
}
