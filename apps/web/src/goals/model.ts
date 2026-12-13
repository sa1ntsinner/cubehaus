/**
 * The day's goals (DESIGN.md section 14d): what a person sets for a day, each a kind of
 * work and a number, on some days of the week. The plan is one synced setting
 * (`goals.v1`); what was done is never stored by hand, it is counted from what the app
 * already records (count.ts), and each day keeps a small record of its targets and what
 * was reached (history.ts), so a target changed later does not rewrite the past.
 */

export const GOALS_KEY = "goals.v1";

/**
 * The kinds of work, each counted from a record the app already keeps (count.ts):
 * - `solves`: timed solves saved on the timer, any puzzle or one (`event`);
 * - `cross`, `cross-pair`, `xcross`, `pair`: trainer rounds that went right;
 * - `slow`: slow turning runs;
 * - `look-pll`, `look-oll`: cases named right at one look;
 * - `drill`: algorithm drill attempts not marked missed, of one set (`set`);
 * - `cases`: cases put into learning in Algorithms;
 * - `minutes`: active minutes from the activity record;
 * - `inspection`: the day's timed solves inspected no shorter than the target, in whole
 *   seconds: reached when the day's median inspection is at least that long;
 * - `cross-plan`: the day's Cross attempts with the person's own length given, the share
 *   in whole percent whose plan was no longer than the shortest + 1;
 * - `competition`: competition rounds (an ao5, or a mo3) finished that day.
 *
 * A goal is a minimum unless it says `bound: "max"`: a ceiling, "no more than", which only
 * `solves` takes (the day's timed solves). A plan stored before ceilings existed has no
 * bound and reads as minimums.
 */
export const goalKinds = [
  "solves",
  "cross",
  "cross-pair",
  "xcross",
  "pair",
  "slow",
  "look-pll",
  "look-oll",
  "drill",
  "cases",
  "minutes",
  "inspection",
  "cross-plan",
  "competition",
] as const;
export type GoalKind = (typeof goalKinds)[number];

/** Kinds that open a trainer or Algorithms: they need Algorithms on (Settings). */
export const algorithmKinds: readonly GoalKind[] = [
  "cross",
  "cross-plan",
  "cross-pair",
  "xcross",
  "pair",
  "slow",
  "look-pll",
  "look-oll",
  "drill",
  "cases",
];

export type Goal = {
  id: string;
  kind: GoalKind;
  target: number;
  /** `solves`: the puzzle (an event id); absent for any. */
  event?: string;
  /** `drill`: the algorithm set. */
  set?: string;
  /** `solves` only: a ceiling, no more than `target` a day. Absent: a minimum. */
  bound?: "max";
  /** A ceiling's rule: solving from 00:00 to 05:00 local time is advised against. */
  night?: true;
  /** A ceiling's rule: two ao12 in a row over this (ms) are advised against. */
  ao12Ms?: number;
  /** The days of the week it is for, Monday the lowest bit; 127 is every day. */
  days: number;
  /** Kept in the plan and not asked for until taken up again. */
  paused?: boolean;
  /** Epoch ms; it counts from the start of that local day. */
  createdAt: number;
};

export const EVERY_DAY = 127;
export const WEEKDAYS = 31;
export const MAX_TARGET = 9999;
/** The most goals a plan holds: a day of more is a list, not a plan. */
export const MAX_GOALS = 24;
/** A ceiling's ao12 rule: 12.0 s unless changed, in tenths from 1.0 s to 10 minutes. */
export const DEFAULT_AO12_MS = 12_000;
export const MIN_AO12_MS = 1_000;
export const MAX_AO12_MS = 600_000;

/** The most a target may be: a share in percent stops at 100. */
export const maxTargetOf = (kind: GoalKind) =>
  kind === "cross-plan" ? 100 : MAX_TARGET;

/** A ceiling: no more than its target. */
export const isCeiling = (goal: { bound?: "max" | undefined }) =>
  goal.bound === "max";

const isKind = (value: unknown): value is GoalKind =>
  typeof value === "string" && (goalKinds as readonly string[]).includes(value);
const isName = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9-]{1,32}$/.test(value);

/** The plan as stored; anything it cannot read is left out, never thrown. */
export function parsePlan(text: string | null | undefined): Goal[] {
  if (!text) return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const list =
    value && typeof value === "object" && Array.isArray((value as Plan).goals)
      ? (value as Plan).goals
      : [];
  const seen = new Set<string>();
  const out: Goal[] = [];
  for (const item of list as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const { id, kind, target, event, set, days, paused, createdAt } = raw;
    const { bound, night, ao12Ms } = raw;
    if (typeof id !== "string" || !id || id.length > 64 || seen.has(id))
      continue;
    if (!isKind(kind)) continue;
    if (!Number.isInteger(target) || (target as number) < 1) continue;
    if (kind === "drill" && !isName(set)) continue;
    const max = kind === "solves" && bound === "max";
    seen.add(id);
    out.push({
      id,
      kind,
      target: Math.min(target as number, maxTargetOf(kind)),
      ...(kind === "solves" && isName(event) ? { event } : {}),
      ...(kind === "drill" ? { set: set as string } : {}),
      ...(max ? { bound: "max" as const } : {}),
      ...(max && night === true ? { night: true as const } : {}),
      ...(max &&
      Number.isInteger(ao12Ms) &&
      (ao12Ms as number) >= MIN_AO12_MS &&
      (ao12Ms as number) <= MAX_AO12_MS
        ? { ao12Ms: ao12Ms as number }
        : {}),
      days:
        Number.isInteger(days) &&
        (days as number) > 0 &&
        (days as number) <= EVERY_DAY
          ? (days as number)
          : EVERY_DAY,
      ...(paused === true ? { paused: true } : {}),
      createdAt:
        typeof createdAt === "number" && Number.isFinite(createdAt)
          ? createdAt
          : 0,
    });
    if (out.length === MAX_GOALS) break;
  }
  return out;
}
type Plan = { v: 1; goals: Goal[] };

export function planText(goals: readonly Goal[]): string {
  return JSON.stringify({ v: 1, goals: [...goals] } satisfies Plan);
}

/** Days are local calendar days, `YYYY-MM-DD` (day.ts `localDayKey`). */
const parts = (day: string) =>
  day.split("-").map(Number) as [number, number, number];

/** The day's weekday: 0 Monday … 6 Sunday. */
export function weekdayOf(day: string): number {
  const [y, m, d] = parts(day);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}

/** The day `n` days after (before, when negative). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = parts(day);
  const date = new Date(y, m - 1, d + n);
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Local midnight to the next local midnight, in epoch ms (a day of 23 or 25 hours too). */
export function dayRange(day: string): [number, number] {
  const [y, m, d] = parts(day);
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}

/** The Monday of the day's week. */
export const weekStart = (day: string) => addDays(day, -weekdayOf(day));

export const dayOfMs = (ms: number) => {
  const date = new Date(ms);
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

/** Whether a goal is asked for on a day: not paused, one of its weekdays, made by then. */
export function onDay(goal: Goal, day: string): boolean {
  return (
    !goal.paused &&
    (goal.days & (1 << weekdayOf(day))) !== 0 &&
    dayOfMs(goal.createdAt) <= day
  );
}

/** The work a goal counts: its kind, and the puzzle or set where it names one. */
export type Work = {
  kind: GoalKind;
  event?: string | undefined;
  set?: string | undefined;
  bound?: "max" | undefined;
};

/** What a goal counts, as a key of a day's tally (count.ts). */
export function tallyKey(goal: Work): string {
  if (goal.kind === "solves") return `solves:${goal.event ?? "*"}`;
  if (goal.kind === "drill") return `drill:${goal.set}`;
  return goal.kind;
}

/**
 * Two goals that ask the same of the same work (a plan keeps one of each): a ceiling and a
 * minimum of the same solves are two goals.
 */
export const sameWork = (a: Work, b: Work) =>
  tallyKey(a) === tallyKey(b) && isCeiling(a) === isCeiling(b);
