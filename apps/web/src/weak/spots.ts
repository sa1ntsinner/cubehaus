import type { MarkedSolve, SolveMark } from "@cubehaus/core";
import type { TrainerAttempt } from "@cubehaus/storage";
import { addDays, dayOfMs, dayRange } from "../goals/model";
import { crossLengths, lookGroup, lookPick } from "../trainers/log";

/**
 * Weak spots (DESIGN.md section 14f): what goes wrong most often, across the trainers and
 * the marks put on solves, read from what is already stored and nothing else. Four kinds:
 *
 * - `cross`: a length of the shortest cross where the person's own plan was longer than
 *   the shortest + 1 (Cross, with the length given);
 * - `f2l`: an F2L case of Mine missed, or slower than 1.25 times the person's usual F2L
 *   case (the median clean attempt of all their F2L drills in the window);
 * - `look`: a PLL or OLL case taken for another one in Recognise;
 * - `mark`: a step marked as what cost a solve its time.
 *
 * Each is weighed the same way: the share of the times it came up that it went wrong
 * (`misses / tries`), so one list can hold all four. For a mark, the times it came up are
 * the solves marked at all: a solve without a mark says nothing either way. A spot needs
 * five tries of the same thing, two that went wrong, and a share of a fifth or more.
 */

/** The windows of time the page reads: the last 7 days by default, or 30. */
export const WINDOWS = [7, 30] as const;
export type WindowDays = (typeof WINDOWS)[number];
/** Tries of one thing before it is judged at all. */
export const MIN_TRIES = 5;
/** Times it went wrong before it is a spot. */
export const MIN_MISSES = 2;
/** The share that makes a spot. */
export const MIN_SHARE = 0.2;
/** Clean F2L drill attempts the person's usual time rests on. */
export const MIN_USUAL = 20;
/** An F2L attempt slower than the usual by this factor went wrong. */
export const SLOW_FACTOR = 1.25;
/** The most lines the page shows. */
export const MAX_SPOTS = 12;

type Base = {
  /** Unique across the list. */
  key: string;
  /** `misses / tries`, 0 to 1. */
  weight: number;
  misses: number;
  tries: number;
};
export type CrossSpot = Base & { kind: "cross"; optimum: number };
export type F2lSpot = Base & {
  kind: "f2l";
  set: string;
  caseId: string;
  /** The median of the case's clean attempts; null when every one was missed. */
  medianMs: number | null;
  usualMs: number;
  /** The attempts marked missed. */
  missed: number;
};
export type LookSpot = Base & {
  kind: "look";
  set: "pll" | "oll";
  /** The case shown. */
  caseId: string;
  /** The case it was taken for. */
  chose: string;
  /** PLL: the training group every one of these mistakes was in, when it holds both. */
  group: string | null;
};
export type MarkSpot = Base & { kind: "mark"; mark: SolveMark };
export type Spot = CrossSpot | F2lSpot | LookSpot | MarkSpot;

/** What a collector found: its spots, the things with enough tries, the rows it read. */
export type Found<S extends Spot = Spot> = {
  spots: S[];
  judged: number;
  seen: number;
};

const inWindow = (at: number, from: number, to: number) =>
  at >= from && at < to;

const isSpot = (misses: number, tries: number) =>
  tries >= MIN_TRIES && misses >= MIN_MISSES && misses / tries >= MIN_SHARE;

const byWeight = (a: Spot, b: Spot) =>
  b.weight - a.weight || b.misses - a.misses;

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** The first instant of a window of `days` local days, today among them. */
export function windowStart(now: number, days: number): number {
  return dayRange(addDays(dayOfMs(now), -(days - 1)))[0];
}

/** Cross attempts (`tr-cross`) with a length given, by the shortest cross's length. */
export function crossSpots(
  attempts: readonly TrainerAttempt[],
  from: number,
  to: number,
): Found<CrossSpot> {
  const by = new Map<number, { tries: number; misses: number }>();
  let seen = 0;
  for (const attempt of attempts) {
    if (!inWindow(attempt.at, from, to)) continue;
    const { optimum, own } = crossLengths(attempt);
    if (optimum === null || own === null) continue;
    seen++;
    const entry = by.get(optimum) ?? { tries: 0, misses: 0 };
    entry.tries++;
    if (own > optimum + 1) entry.misses++;
    by.set(optimum, entry);
  }
  let judged = 0;
  const spots: CrossSpot[] = [];
  for (const [optimum, { tries, misses }] of by) {
    if (tries >= MIN_TRIES) judged++;
    if (isSpot(misses, tries))
      spots.push({
        kind: "cross",
        key: `cross:${optimum}`,
        optimum,
        misses,
        tries,
        weight: misses / tries,
      });
  }
  return { spots: spots.sort(byWeight), judged, seen };
}

/** Where a PLL view is trained, and whether a group's answers hold a case. */
export type GroupWhere = {
  groupOf(caseId: string, auf: number): string | null;
  holds(group: string, caseId: string): boolean;
};

/**
 * Recognise answers of one set: for each case shown, each case it was taken for. Wrong
 * answers from before the pick was kept (2026-12-07) count as shown and name no pair.
 */
export function lookSpots(
  set: "pll" | "oll",
  attempts: readonly TrainerAttempt[],
  from: number,
  to: number,
  where?: GroupWhere,
): Found<LookSpot> {
  const shown = new Map<string, number>();
  const pairs = new Map<
    string,
    { caseId: string; chose: string; misses: number; groups: (string | null)[] }
  >();
  let seen = 0;
  for (const attempt of attempts) {
    if (!inWindow(attempt.at, from, to)) continue;
    seen++;
    const { caseId, chose } = lookPick(attempt);
    shown.set(caseId, (shown.get(caseId) ?? 0) + 1);
    if (!chose || chose === caseId) continue;
    const key = `${caseId}>${chose}`;
    const pair = pairs.get(key) ?? { caseId, chose, misses: 0, groups: [] };
    pair.misses++;
    pair.groups.push(
      set === "pll"
        ? (lookGroup(attempt) ?? where?.groupOf(caseId, attempt.auf) ?? null)
        : null,
    );
    pairs.set(key, pair);
  }
  let judged = 0;
  for (const tries of shown.values()) if (tries >= MIN_TRIES) judged++;
  const spots: LookSpot[] = [];
  for (const [key, { caseId, chose, misses, groups }] of pairs) {
    const tries = shown.get(caseId) ?? 0;
    if (!isSpot(misses, tries)) continue;
    const first = groups[0] ?? null;
    const one =
      first !== null &&
      groups.every((group) => group === first) &&
      where?.holds(first, chose) === true;
    spots.push({
      kind: "look",
      key: `${set}:${key}`,
      set,
      caseId,
      chose,
      group: one ? first : null,
      misses,
      tries,
      weight: misses / tries,
    });
  }
  return { spots: spots.sort(byWeight), judged, seen };
}

/** One F2L slot's drill: the cases in Mine, and every attempt of the set. */
export type F2lSet = {
  set: string;
  mine: readonly string[];
  attempts: readonly TrainerAttempt[];
};

/**
 * F2L cases of Mine against the person's usual: the median of every clean F2L drill
 * attempt in the window, all four slots together.
 */
export function f2lSpots(
  sets: readonly F2lSet[],
  from: number,
  to: number,
): Found<F2lSpot> {
  const own = sets.map(({ set, mine, attempts }) => ({
    set,
    mine,
    attempts: attempts.filter((attempt) => inWindow(attempt.at, from, to)),
  }));
  const seen = own.reduce((sum, each) => sum + each.attempts.length, 0);
  const clean = own.flatMap(({ attempts }) =>
    attempts.filter((attempt) => !attempt.missed).map((a) => a.execMs),
  );
  const usual = clean.length >= MIN_USUAL ? median(clean) : null;
  if (usual === null) return { spots: [], judged: 0, seen };
  let judged = 0;
  const spots: F2lSpot[] = [];
  for (const { set, mine, attempts } of own)
    for (const caseId of mine) {
      const tries = attempts.filter((attempt) => attempt.caseId === caseId);
      if (tries.length < MIN_TRIES) continue;
      judged++;
      const misses = tries.filter(
        (attempt) => attempt.missed || attempt.execMs > usual * SLOW_FACTOR,
      ).length;
      const missed = tries.filter((attempt) => attempt.missed).length;
      const medianMs = median(
        tries.filter((attempt) => !attempt.missed).map((a) => a.execMs),
      );
      if (!isSpot(misses, tries.length)) continue;
      spots.push({
        kind: "f2l",
        key: `f2l:${set}:${caseId}`,
        set,
        caseId,
        medianMs,
        usualMs: usual,
        missed,
        misses,
        tries: tries.length,
        weight: misses / tries.length,
      });
    }
  return { spots: spots.sort(byWeight), judged, seen };
}

/** The marks on solves: each step by its share of the solves marked at all. */
export function markSpots(
  marked: readonly MarkedSolve[],
  from: number,
  to: number,
): Found<MarkSpot> {
  const counts = new Map<SolveMark, number>();
  let seen = 0;
  for (const solve of marked) {
    if (!solve.mark || !inWindow(solve.startedAt, from, to)) continue;
    seen++;
    counts.set(solve.mark, (counts.get(solve.mark) ?? 0) + 1);
  }
  if (seen < MIN_TRIES) return { spots: [], judged: 0, seen };
  const spots: MarkSpot[] = [];
  for (const [mark, misses] of counts)
    if (isSpot(misses, seen))
      spots.push({
        kind: "mark",
        key: `mark:${mark}`,
        mark,
        misses,
        tries: seen,
        weight: misses / seen,
      });
  return { spots: spots.sort(byWeight), judged: 1, seen };
}

/** One list from every collector's spots: the weakest first, the more often missed first. */
export function rankSpots(lists: readonly (readonly Spot[])[]): Spot[] {
  return lists.flat().sort(byWeight).slice(0, MAX_SPOTS);
}

/**
 * What the page says: the list; nothing standing out (enough tries, nothing goes wrong
 * often); too little to judge yet; or nothing recorded in the window at all.
 */
export function verdictOf(
  found: readonly Found[],
): "spots" | "clear" | "thin" | "empty" {
  if (found.some((each) => each.spots.length > 0)) return "spots";
  if (found.some((each) => each.judged > 0)) return "clear";
  if (found.some((each) => each.seen > 0)) return "thin";
  return "empty";
}

/** Cross's level for a length of the shortest cross. */
export function crossLevelOf(
  optimum: number,
): "five" | "six" | "seven" | "eight" | "any" {
  if (optimum <= 5) return "five";
  if (optimum === 6) return "six";
  if (optimum === 7) return "seven";
  if (optimum === 8) return "eight";
  return "any";
}

/**
 * Where a spot is trained: the address, the trainer's remembered choices to set before it
 * opens (stored settings), and for an F2L case the case to draw first.
 */
export type Exercise = {
  route: string;
  choices: [string, string][];
  pair?: readonly [string, string];
  first?: { set: string; caseId: string };
};

export const F2L_SETS = [
  "f2l",
  "f2l-left",
  "f2l-back",
  "f2l-back-left",
] as const;

/** `mine`: how many cases each F2L slot set has in Mine. */
export function exerciseOf(
  spot: Spot,
  mine: Readonly<Record<string, number>>,
): Exercise {
  const recognise = (set: "pll" | "oll") =>
    `#/trainers/${set}/practice/recognise`;
  switch (spot.kind) {
    case "cross":
      return {
        route: "#/trainers/cross/practice/cross",
        choices: [["trainers.cross.level", crossLevelOf(spot.optimum)]],
      };
    case "f2l":
      return {
        route: `#/trainers/${spot.set}/practice`,
        choices: [],
        first: { set: spot.set, caseId: spot.caseId },
      };
    case "look": {
      const pair = [spot.caseId, spot.chose] as const;
      if (spot.set === "oll")
        return {
          pair,
          route: recognise("oll"),
          choices: [
            ["trainers.oll.group", "all"],
            ["trainers.look.answer", "near"],
          ],
        };
      return spot.group
        ? { pair, route: `${recognise("pll")}/${spot.group}`, choices: [] }
        : {
            pair,
            route: `${recognise("pll")}/all`,
            choices: [["trainers.look.answer", "near"]],
          };
    }
    case "mark":
      switch (spot.mark) {
        case "cross":
          return { route: "#/trainers/cross/practice/cross", choices: [] };
        case "f2l": {
          const set = F2L_SETS.reduce<string | null>(
            (best, each) =>
              (mine[each] ?? 0) > (best === null ? 0 : (mine[best] ?? 0))
                ? each
                : best,
            null,
          );
          return set
            ? {
                route: `#/trainers/${set}/practice`,
                choices: [[`trainer.pool.${set}`, "mine"]],
              }
            : { route: "#/trainers/f2l/practice", choices: [] };
        }
        case "oll":
        case "pll":
          return { route: recognise(spot.mark), choices: [] };
        case "lockup":
          return { route: "#/trainers/slow/practice", choices: [] };
      }
  }
}

/** An F2L case the person named for a solve: its slot's set and the case. */
export type NamedCase = { set: string; caseId: string };

/**
 * The exercise a solve's mark leads to from its window (DESIGN.md section 8, *The solve
 * window*): the same trainer Weak spots opens for that step, and for F2L the case the
 * person named (`Which case?`) drawn first. A lockup has no exercise of its own; nothing
 * is guessed from the scramble.
 */
export function practiceOf(
  mark: "cross" | "f2l" | "oll" | "pll" | "lockup",
  mine: Readonly<Record<string, number>>,
  named: NamedCase | null = null,
): Exercise | null {
  if (mark === "lockup") return null;
  if (mark === "f2l" && named)
    return {
      route: `#/trainers/${named.set}/practice`,
      choices: [[`trainer.pool.${named.set}`, "mine"]],
      first: named,
    };
  return exerciseOf(
    { kind: "mark", key: "", mark, weight: 0, misses: 0, tries: 0 },
    mine,
  );
}
