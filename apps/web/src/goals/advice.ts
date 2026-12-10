import { dayOfMs, dayRange, type Goal, isCeiling, onDay } from "./model";

/**
 * The timer's advice (DESIGN.md section 14d): a ceiling of timed solves holds three stop
 * signals, each said once a local day in one line, at rest after the solve that brought
 * it, with a way to a trainer. Nothing is blocked; solving on is always possible.
 *
 * - `ceiling`: the day's solves the ceiling counts reached its target;
 * - `night`: a solve started from 00:00 to 05:00 local time (the ceiling's `night`);
 * - `ao12`: the twelve newest solves of today in the open session and the twelve before
 *   them, two ao12 that share no solve, are both over the ceiling's `ao12Ms`.
 *
 * What was said is kept per local day in the synced setting `goals.advice.YYYY-MM-DD`, a
 * JSON list of kinds, so it is said once on every device together.
 */
export const adviceKinds = ["ceiling", "ao12", "night"] as const;
export type AdviceKind = (typeof adviceKinds)[number];

export const ADVICE_PREFIX = "goals.advice.";
export const adviceKey = (day: string) => `${ADVICE_PREFIX}${day}`;

/** The night: from 00:00 (in) to 05:00 (out), read on the local wall clock. */
export const NIGHT_FROM_HOUR = 0;
export const NIGHT_TO_HOUR = 5;

/** Whether a moment is in the night, on the wall clock (a change of the clocks included). */
export function atNight(ms: number): boolean {
  const hour = new Date(ms).getHours();
  return hour >= NIGHT_FROM_HOUR && hour < NIGHT_TO_HOUR;
}

export function parseShown(text: string | null | undefined): Set<AdviceKind> {
  if (!text) return new Set();
  try {
    const value: unknown = JSON.parse(text);
    return new Set(
      Array.isArray(value)
        ? value.filter((kind): kind is AdviceKind =>
            (adviceKinds as readonly unknown[]).includes(kind),
          )
        : [],
    );
  } catch {
    return new Set();
  }
}

export const shownText = (kinds: Iterable<AdviceKind>) =>
  JSON.stringify([...new Set(kinds)].sort());

/** An average over the threshold as shown, to hundredths (12.004 is 12.00); a DNF is over. */
const over = (ao12: number, limitMs: number) =>
  !Number.isNaN(ao12) && Math.round(ao12 / 10) * 10 > limitMs;

/**
 * Two ao12 in a row over the threshold: the newest twelve solves and the twelve before
 * them, all 24 started today (from `dayStart`), each twelve's ao12 (as the app computes
 * it: the best and the worst left out, two DNFs a DNF) over `limitMs`. `rows` are the open
 * session's solves, newest first, each with the ao12 ending at it.
 */
export function twoAo12Over(
  rows: readonly { at: number; ao12: number }[],
  dayStart: number,
  limitMs: number,
): boolean {
  const newest = rows[0];
  const older = rows[12];
  const oldest = rows[23];
  if (!newest || !older || !oldest || oldest.at < dayStart) return false;
  return over(newest.ao12, limitMs) && over(older.ao12, limitMs);
}

/**
 * The advice a solve just saved brings, or null: the first of the ceiling, the averages
 * and the hour that a ceiling asked for today holds and that was not said today. A ceiling
 * that names a puzzle speaks only for that puzzle's solves and sessions.
 */
export function adviceFor({
  goals,
  today,
  done,
  solve,
  sessionEvent,
  rows,
  shown,
}: {
  goals: readonly Goal[];
  today: string;
  /** What each goal reached today (read.ts). */
  done: ReadonlyMap<string, number | null>;
  /** The solve just saved: when it started, and its puzzle. */
  solve: { at: number; event: string };
  /** The open session's puzzle and its solves, newest first. */
  sessionEvent: string;
  rows: readonly { at: number; ao12: number }[];
  shown: ReadonlySet<AdviceKind>;
}): { kind: AdviceKind; goal: Goal } | null {
  if (dayOfMs(solve.at) !== today) return null;
  const ceilings = goals.filter(
    (goal) =>
      isCeiling(goal) &&
      onDay(goal, today) &&
      (!goal.event || goal.event === solve.event),
  );
  const [dayStart] = dayRange(today);
  for (const kind of adviceKinds) {
    if (shown.has(kind)) continue;
    for (const goal of ceilings) {
      const said =
        kind === "ceiling"
          ? (done.get(goal.id) ?? 0) >= goal.target
          : kind === "ao12"
            ? goal.ao12Ms !== undefined &&
              (!goal.event || goal.event === sessionEvent) &&
              twoAo12Over(rows, dayStart, goal.ao12Ms)
            : goal.night === true && atNight(solve.at);
      if (said) return { kind, goal };
    }
  }
  return null;
}
