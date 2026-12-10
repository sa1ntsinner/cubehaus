import { type EventId, eventInfo, isEventId, newId } from "@cubehaus/core";
import {
  DEFAULT_AO12_MS,
  EVERY_DAY,
  type Goal,
  type GoalKind,
  isCeiling,
  MAX_GOALS,
  sameWork,
  WEEKDAYS,
  type Work,
} from "./model";
import type { TodayWords } from "./words";

/**
 * What a goal is made from in the add row: one plate per kind, with the three drills a
 * cuber reaches for first as plates of their own, and any other set behind `Other drill`.
 */
export type KindChoice = {
  id: string;
  kind: GoalKind;
  set?: string;
  bound?: "max";
};
export const kindChoices: readonly KindChoice[] = [
  { id: "solves", kind: "solves" },
  { id: "solves-max", kind: "solves", bound: "max" },
  { id: "inspection", kind: "inspection" },
  { id: "cross", kind: "cross" },
  { id: "cross-pair", kind: "cross-pair" },
  { id: "xcross", kind: "xcross" },
  { id: "pair", kind: "pair" },
  { id: "slow", kind: "slow" },
  { id: "look-pll", kind: "look-pll" },
  { id: "look-oll", kind: "look-oll" },
  { id: "drill-pll", kind: "drill", set: "pll" },
  { id: "drill-oll", kind: "drill", set: "oll" },
  { id: "drill-coll", kind: "drill", set: "coll" },
  { id: "drill-other", kind: "drill" },
  { id: "cases", kind: "cases" },
  { id: "minutes", kind: "minutes" },
];

/** The algorithm sets a drill goal can name (Algorithms' sets, each one drilled apart). */
export const drillSets = [
  "pll",
  "oll",
  "coll",
  "cmll",
  "ollcp",
  "f2l",
  "ls-right",
  "ls-front",
  "oh-pll",
  "oh-oll",
  "two-oll",
  "two-pbl",
  "two-cll",
  "four-parity",
  "four-l2c",
  "four-l2e",
  "five-l2c",
  "five-l2e",
] as const;

/** A set as cubers say it: `PLL`, `2×2 CLL`, `OH PLL`, `4×4 parity`. */
export function setName(set: string, language: "en" | "ru"): string {
  const [head, ...rest] = set.split("-");
  const tail = rest.join("-");
  const word = (text: string) =>
    text === "parity"
      ? language === "ru"
        ? "паритет"
        : "parity"
      : text === "ls-right"
        ? "LS R U' R'"
        : text === "ls-front"
          ? "LS F' U F"
          : text.toUpperCase();
  if (set.startsWith("ls-")) return word(set);
  if (head === "two") return `2×2 ${word(tail)}`;
  if (head === "four") return `4×4 ${word(tail)}`;
  if (head === "five") return `5×5 ${word(tail)}`;
  if (head === "oh") return `OH ${word(tail)}`;
  return word(set);
}

/** The three values offered first for a kind, and the one it starts on. */
export function presetsOf(
  kind: GoalKind,
  bound?: "max",
): { values: number[]; start: number } {
  if (bound === "max") return { values: [50, 100, 150], start: 100 };
  switch (kind) {
    case "solves":
      return { values: [50, 100, 200], start: 100 };
    case "inspection":
      return { values: [5, 8, 10], start: 8 };
    case "drill":
      return { values: [50, 100, 200], start: 100 };
    case "look-pll":
    case "look-oll":
      return { values: [20, 50, 100], start: 50 };
    case "cases":
      return { values: [1, 2, 5], start: 1 };
    case "minutes":
      return { values: [15, 30, 60], start: 30 };
    default:
      return { values: [10, 20, 50], start: 20 };
  }
}

/** The stepper's step for a kind's target. */
export function stepOf(kind: GoalKind, target: number): number {
  if (kind === "cases" || kind === "inspection") return 1;
  if (kind === "solves" || kind === "drill" || kind.startsWith("look-"))
    return target < 20 ? 1 : 10;
  return target < 10 ? 1 : 5;
}

/** A goal's name: `Solves`, `3×3 solves`, `PLL drill`, `Solves, at most`, `Inspection`. */
export function goalName(
  goal: Work,
  t: TodayWords,
  language: "en" | "ru",
): string {
  if (goal.kind === "drill" && goal.set)
    return t.drillOf(setName(goal.set, language));
  const puzzle =
    goal.kind === "solves" && goal.event && isEventId(goal.event)
      ? eventInfo(goal.event as EventId).label
      : null;
  if (isCeiling(goal)) return t.atMost(puzzle);
  if (puzzle) return t.solvesOf(puzzle);
  return t.kinds[goal.kind];
}

export const choiceName = (
  choice: KindChoice,
  t: TodayWords,
  language: "en" | "ru",
) =>
  choice.id === "drill-other"
    ? t.otherDrill
    : goalName(
        { kind: choice.kind, set: choice.set, bound: choice.bound },
        t,
        language,
      );

/** Days as said: `Every day`, `Weekdays`, `Mon, Wed, Fri`. */
export function daysName(days: number, t: TodayWords): string {
  if (days === EVERY_DAY) return t.everyDay;
  if (days === WEEKDAYS) return t.weekdays;
  if (days === 96) return t.weekends;
  return t.dayShort.filter((_, index) => days & (1 << index)).join(", ");
}

/**
 * A new goal. A ceiling of solves comes with its two rules on: not after midnight, and two
 * ao12 in a row over 12.0 s; both are changed or taken off in the plan.
 */
export function makeGoal(
  input: Pick<Goal, "kind" | "target"> & {
    event?: string;
    set?: string;
    bound?: "max";
  },
  now = Date.now(),
): Goal {
  const max = input.kind === "solves" && input.bound === "max";
  return {
    id: newId(now),
    kind: input.kind,
    target: input.target,
    ...(input.kind === "solves" && input.event ? { event: input.event } : {}),
    ...(input.kind === "drill" && input.set ? { set: input.set } : {}),
    ...(max
      ? { bound: "max" as const, night: true as const, ao12Ms: DEFAULT_AO12_MS }
      : {}),
    days: EVERY_DAY,
    createdAt: now,
  };
}

/** Adds the goals whose work is not in the plan yet; returns the plan and how many came in. */
export function withGoals(
  plan: readonly Goal[],
  added: readonly Goal[],
): { goals: Goal[]; added: number } {
  const goals = [...plan];
  let count = 0;
  for (const goal of added) {
    if (goals.length >= MAX_GOALS) break;
    if (goals.some((each) => sameWork(each, goal))) continue;
    goals.push(goal);
    count++;
  }
  return { goals, added: count };
}

/** Ready plans, one press away: what each holds, in order. */
export type StarterId = "fundamentals" | "lastLayer" | "full";
export const starters: Record<
  StarterId,
  readonly (Pick<Goal, "kind" | "target"> & { set?: string })[]
> = {
  fundamentals: [
    { kind: "solves", target: 50 },
    { kind: "cross", target: 20 },
    { kind: "slow", target: 20 },
  ],
  lastLayer: [
    { kind: "look-pll", target: 50 },
    { kind: "look-oll", target: 50 },
    { kind: "drill", set: "pll", target: 50 },
    { kind: "drill", set: "oll", target: 50 },
  ],
  full: [
    { kind: "solves", target: 100 },
    { kind: "cross-pair", target: 20 },
    { kind: "slow", target: 50 },
    { kind: "drill", set: "oll", target: 100 },
    { kind: "drill", set: "pll", target: 100 },
    { kind: "drill", set: "coll", target: 100 },
  ],
};

/** Where a goal's work is done: the route, and the trainer's own choice to set first. */
export function workOf(goal: Pick<Goal, "kind" | "set">): {
  route: string;
  crossMode?: "cross" | "pair";
} {
  switch (goal.kind) {
    case "cross":
      return { route: "#/trainers/cross/practice", crossMode: "cross" };
    case "cross-pair":
      return { route: "#/trainers/cross/practice", crossMode: "pair" };
    case "xcross":
      return { route: "#/trainers/xcross/practice" };
    case "pair":
      return { route: "#/trainers/pair/practice" };
    case "slow":
      return { route: "#/trainers/slow/practice" };
    // The trainers' addresses (cube1's `trainers/cube-sets.ts`): PLL and OLL name the way
    // after the mode, every other set drilled on the cube stands in place of the trainer.
    case "look-pll":
      return { route: "#/trainers/pll/practice/recognise" };
    case "look-oll":
      return { route: "#/trainers/oll/practice/recognise" };
    case "drill": {
      const set = goal.set ?? "pll";
      return {
        route:
          set === "pll" || set === "oll"
            ? `#/trainers/${set}/practice/cube`
            : `#/trainers/${set}/practice`,
      };
    }
    case "cases":
      return { route: "#/train" };
    default:
      return { route: "#/" };
  }
}
