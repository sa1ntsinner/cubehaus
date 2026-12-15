import type { Store } from "@cubehaus/storage";
import { runsFinishedOn } from "./competition-runs";
import { doneOf, inspectionFigures, measuredOf, tallies } from "./count";
import {
  DAY_PREFIX,
  type DaySnapshot,
  dayKey,
  dayText,
  deriveDay,
  parseDay,
  settleDay,
  streakOf,
} from "./days";
import {
  addDays,
  dayOfMs,
  dayRange,
  GOALS_KEY,
  type Goal,
  inMinutes,
  parsePlan,
  UNITS_KEY,
  withUnits,
} from "./model";

/** Days back a missing day is still filled in from the records. */
const FILL_DAYS = 60;
/** Days back a kept day may still grow (work from another device synced late). */
const GROW_DAYS = 7;

export type InspectionFigures = ReturnType<typeof inspectionFigures>;

export type TodayModel = {
  today: string;
  /** When the read began (epoch ms): it holds every solve saved before then. */
  at: number;
  goals: Goal[];
  /**
   * What each goal of the plan reached today; null for minutes while the record is off,
   * and for inspection while it is off and no solve of today kept a length.
   */
  done: ReadonlyMap<string, number | null>;
  /** The inspection goal's figures for today, by goal id. */
  figures: ReadonlyMap<string, InspectionFigures>;
  recordOn: boolean;
  /** Today taken as a rest day. */
  rest: boolean;
  /** Each day's record, today's included, by day. */
  days: ReadonlyMap<string, DaySnapshot>;
  streak: { current: number; best: number };
};

/** A day's goals and targets, without what they reached: what fixes a day's shape. */
const shape = (snapshot: DaySnapshot | null) =>
  snapshot
    ? JSON.stringify([
        snapshot.rest ?? false,
        snapshot.goals.map((goal) => [goal.id, goal.target]),
      ])
    : "";

/**
 * Reads the plan and counts it, from the records, for today and for the days whose record
 * is missing or may still grow; writes back the day records that changed. With `history`
 * off only today is read (the timer's ring) and only a change of today's goals is written.
 */
export async function readToday(
  store: Pick<Store, "goals" | "settings" | "activity">,
  {
    now = Date.now(),
    history = true,
    inspectionOn = true,
    runs = runsFinishedOn,
  }: {
    now?: number;
    history?: boolean;
    inspectionOn?: boolean;
    /** Competition runs finished by day: competition-runs.ts unless a test says. */
    runs?: typeof runsFinishedOn;
  } = {},
): Promise<TodayModel> {
  const today = dayOfMs(now);
  const [planText, unitText, storedText, control] = await Promise.all([
    store.settings.get(GOALS_KEY),
    store.settings.get(UNITS_KEY),
    history
      ? store.goals.settings(DAY_PREFIX)
      : store.settings
          .get(dayKey(today))
          .then((text) => (text ? { [dayKey(today)]: text } : {})),
    store.activity.state(),
  ]);
  const goals = withUnits(parsePlan(planText), unitText);
  const recordOn = control.enabled;
  const stored = new Map<string, DaySnapshot>();
  for (const [key, text] of Object.entries(storedText)) {
    const snapshot = parseDay(text);
    if (snapshot) stored.set(key.slice(DAY_PREFIX.length), snapshot);
  }

  // From the first goal's day (the plan as it is), the days to fill in or let grow.
  const planFirst = goals.reduce<string | null>((first, goal) => {
    const day = dayOfMs(goal.createdAt);
    return first === null || day < first ? day : first;
  }, null);
  let from = today;
  if (history) {
    const floor = addDays(today, -FILL_DAYS);
    for (let day = addDays(today, -1); day >= floor; day = addDays(day, -1)) {
      const grows = day >= addDays(today, -GROW_DAYS) && stored.has(day);
      const missing =
        planFirst !== null && day >= planFirst && !stored.has(day);
      if (grows || missing) from = day;
    }
  }

  const [start] = dayRange(from);
  const [, end] = dayRange(today);
  const spanDays: string[] = [];
  for (let day = from; day <= today; day = addDays(day, 1)) spanDays.push(day);
  const [solves, attempts, cases, active, screens, finished] =
    await Promise.all([
      store.goals.solves(start, end),
      store.goals.attempts(start, end),
      store.goals.cases(start, end),
      recordOn ? store.goals.active(from, today) : Promise.resolve(null),
      // Read only for a plan with a goal in its work's minutes.
      recordOn &&
      goals.some((goal) => goal.kind !== "minutes" && inMinutes(goal))
        ? store.goals.screens(from, today)
        : Promise.resolve(null),
      // Read only for a plan that asks for runs.
      goals.some((goal) => goal.kind === "competition")
        ? runs(store.settings, spanDays).catch(() => new Map<string, number>())
        : Promise.resolve(new Map<string, number>()),
    ]);
  const counts = tallies({
    solves,
    attempts,
    cases,
    active,
    screens,
    competition: [...finished].map(([day, count]) => ({ day, count })),
  });

  const days = new Map(stored);
  const writes: Record<string, string> = {};
  for (let day = from; day <= today; day = addDays(day, 1)) {
    const was = stored.get(day) ?? null;
    if (!was && (planFirst === null || day < planFirst)) continue;
    const settled = settleDay(
      was,
      deriveDay(goals, day, counts.get(day), recordOn, inspectionOn),
      day < today,
    );
    days.set(day, settled);
    const changed =
      day === today
        ? shape(was) !== shape(settled)
        : !was || dayText(was) !== dayText(settled);
    if (changed) writes[dayKey(day)] = dayText(settled);
  }
  if (Object.keys(writes).length > 0)
    await store.settings.setAll(writes).catch(() => {});

  const tally = counts.get(today);
  const [todayStart] = dayRange(today);
  const inspected = solves.flatMap((solve) =>
    solve.at >= todayStart && typeof solve.inspectionMs === "number"
      ? [solve.inspectionMs]
      : [],
  );
  const unmeasured = !inspectionOn && measuredOf(tally) === 0;
  return {
    today,
    at: now,
    goals,
    done: new Map(
      goals.map((goal) => [
        goal.id,
        (inMinutes(goal) && !recordOn) ||
        (goal.kind === "inspection" && unmeasured)
          ? null
          : doneOf(goal, tally),
      ]),
    ),
    figures: new Map(
      goals
        .filter((goal) => goal.kind === "inspection")
        .map((goal) => [goal.id, inspectionFigures(inspected, goal.target)]),
    ),
    recordOn,
    rest: days.get(today)?.rest === true,
    days,
    streak: history ? streakOf(days, today) : { current: 0, best: 0 },
  };
}

/** Takes today as a rest day, or takes the mark back. */
export async function setRest(
  store: Pick<Store, "settings">,
  today: string,
  snapshot: DaySnapshot | undefined,
  rest: boolean,
) {
  const next: DaySnapshot = {
    goals: snapshot?.goals ?? [],
    ...(rest ? { rest: true } : {}),
  };
  await store.settings.set(dayKey(today), dayText(next));
}
