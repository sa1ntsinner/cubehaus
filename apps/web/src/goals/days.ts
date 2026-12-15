import { doneOf, measuredOf, type Tally } from "./count";
import {
  addDays,
  type Goal,
  type GoalKind,
  inMinutes,
  isCeiling,
  onDay,
} from "./model";

/**
 * Each day keeps a small record of its goals: the target each had that day and what it
 * reached, one synced setting per day (`goals.day.YYYY-MM-DD`). Today's is written again
 * as the day goes; a past day's targets never change after (a target changed later does
 * not rewrite it), and what it reached can only grow (a solve from another device that
 * syncs late still counts; a deleted solve does not take a day back). A day the app was
 * not opened on is filled in from the records, with the plan as it is, when it is next
 * read.
 */
export const DAY_PREFIX = "goals.day.";
export const dayKey = (day: string) => `${DAY_PREFIX}${day}`;

export type DayGoal = {
  id: string;
  kind: GoalKind;
  event?: string;
  set?: string;
  /** A ceiling (no more than the target); absent for a minimum, as every day before. */
  bound?: "max";
  /** Counted in minutes of its screen (model.ts `UNITS_KEY`); absent for a count. */
  unit?: "minutes";
  target: number;
  done: number;
};
export type DaySnapshot = {
  goals: DayGoal[];
  /** Taken as a rest day: it neither breaks a run of kept days nor adds to it. */
  rest?: true;
};

export function parseDay(text: string | null | undefined): DaySnapshot | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<DaySnapshot> | null;
    if (!value || !Array.isArray(value.goals)) return null;
    const goals = value.goals
      .filter(
        (goal): goal is DayGoal =>
          !!goal &&
          typeof goal.id === "string" &&
          typeof goal.kind === "string" &&
          Number.isInteger(goal.target) &&
          goal.target > 0 &&
          Number.isInteger(goal.done) &&
          goal.done >= 0,
      )
      .map((goal) => {
        if (goal.bound === undefined || goal.bound === "max") return goal;
        const { bound: _, ...minimum } = goal;
        return minimum;
      });
    return { goals, ...(value.rest === true ? { rest: true } : {}) };
  } catch {
    return null;
  }
}

export const dayText = (snapshot: DaySnapshot) => JSON.stringify(snapshot);

/**
 * A day as the plan and the records give it: each goal asked for that day with what it
 * reached. `minutes` goals are left out while the activity record is off; `inspection`
 * while inspection is off and no solve of the day kept a length.
 */
export function deriveDay(
  goals: readonly Goal[],
  day: string,
  tally: Tally | undefined,
  recordOn = true,
  inspectionOn = true,
): DaySnapshot {
  return {
    goals: goals
      .filter(
        (goal) =>
          onDay(goal, day) &&
          (recordOn || !inMinutes(goal)) &&
          (inspectionOn || goal.kind !== "inspection" || measuredOf(tally) > 0),
      )
      .map((goal) => ({
        id: goal.id,
        kind: goal.kind,
        ...(goal.event ? { event: goal.event } : {}),
        ...(goal.set ? { set: goal.set } : {}),
        ...(isCeiling(goal) ? { bound: "max" as const } : {}),
        ...(goal.unit === "minutes" && inMinutes(goal)
          ? { unit: "minutes" as const }
          : {}),
        target: goal.target,
        done: doneOf(goal, tally),
      })),
  };
}

/**
 * The record a day keeps: today follows the plan (its rest mark kept); a past day keeps
 * its own goals and targets, each reaching the more of what it had and what the records
 * now say; a past day with no record takes the plan's.
 */
export function settleDay(
  stored: DaySnapshot | null,
  derived: DaySnapshot,
  past: boolean,
): DaySnapshot {
  if (!stored) return derived;
  if (!past) return stored.rest ? { ...derived, rest: true } : derived;
  const now = new Map(derived.goals.map((goal) => [goal.id, goal.done]));
  return {
    ...stored,
    goals: stored.goals.map((goal) => ({
      ...goal,
      done: Math.max(goal.done, now.get(goal.id) ?? 0),
    })),
  };
}

export const sameDay = (a: DaySnapshot | null, b: DaySnapshot) =>
  a !== null && dayText(a) === dayText(b);

export type DayState = "done" | "part" | "none" | "rest";

/** A ceiling gone past: more than its target (at the target is still within it). */
export const overOf = (goal: Pick<DayGoal, "bound" | "target" | "done">) =>
  isCeiling(goal) && goal.done > goal.target;

/**
 * A day at a glance: every goal reached, some work, none, or nothing asked (a rest day).
 * A ceiling is no work to do: it neither asks for the day nor fills it, and a day that
 * went past one is not kept.
 */
export function stateOf(snapshot: DaySnapshot): DayState {
  const work = snapshot.goals.filter((goal) => !isCeiling(goal));
  if (snapshot.rest || work.length === 0) return "rest";
  const reached = work.every((goal) => goal.done >= goal.target);
  if (reached && !snapshot.goals.some(overOf)) return "done";
  return reached || work.some((goal) => goal.done > 0) ? "part" : "none";
}

/**
 * How much of the day was done, 0 to 1: each goal's share, capped at its target, averaged
 * over the work asked for (ceilings are not work).
 */
export function shareOf(snapshot: DaySnapshot): number {
  const work = snapshot.goals.filter((goal) => !isCeiling(goal));
  if (work.length === 0) return 0;
  return (
    work.reduce((sum, goal) => sum + Math.min(goal.done / goal.target, 1), 0) /
    work.length
  );
}

/**
 * Days kept in a row: a day is kept when every goal asked for it was reached. A rest day
 * (taken, or a weekday nothing is asked for) is passed over and does not break the run;
 * today, not over yet, adds once it is kept and breaks nothing before. A day with no
 * record before the first goal ends it. `best` is the longest run in the record.
 */
export function streakOf(
  days: ReadonlyMap<string, DaySnapshot>,
  today: string,
): { current: number; best: number } {
  const known = [...days.keys()].filter((day) => day <= today).sort();
  const first = known[0];
  if (first === undefined) return { current: 0, best: 0 };
  let current = 0;
  for (let day = today; day >= first; day = addDays(day, -1)) {
    const snapshot = days.get(day);
    const state = snapshot ? stateOf(snapshot) : "none";
    if (state === "rest") continue;
    if (state === "done") current++;
    else if (day !== today) break;
  }
  let best = 0;
  let run = 0;
  for (let day = first; day <= today; day = addDays(day, 1)) {
    const snapshot = days.get(day);
    const state = snapshot ? stateOf(snapshot) : "none";
    if (state === "rest") continue;
    if (state === "done") best = Math.max(best, ++run);
    else if (day !== today) run = 0;
  }
  return { current, best };
}
