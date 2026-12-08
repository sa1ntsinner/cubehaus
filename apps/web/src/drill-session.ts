import type { TrainerAttempt } from "@cubehaus/storage";

/**
 * The parts of an algorithm drill that outlive one attempt: the scramble not shown twice
 * running, the walk back through what was shown, a sitting's summary, and the count a
 * day's goal reads. One drill serves Algorithms › Drill and Trainers › On the cube, so
 * both read and write the same attempts (DESIGN.md section 14a).
 */

/** One of a case's scrambles, never the one shown last for it while it has another. */
export function pickOther<T>(
  list: readonly T[],
  last: T | null | undefined,
  random: () => number,
): T | undefined {
  const others =
    list.length > 1 && last != null
      ? list.filter((each) => each !== last)
      : list;
  const from = others.length > 0 ? others : list;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}

/**
 * A day's drills of one set on the real cube: every attempt set up from a scramble
 * (`mode` `scramble`) between `from` (inclusive) and `to` (exclusive), and those not
 * marked missed. A recognition answer is stored under its trainer's own set (`tr-pll`,
 * `tr-oll`) and a drill shown as a picture has `mode` `picture`: neither is counted.
 */
export function drillsOn(
  attempts: readonly TrainerAttempt[],
  setId: string,
  from: number,
  to: number,
): { attempts: number; clean: number } {
  let count = 0;
  let clean = 0;
  for (const attempt of attempts) {
    if (attempt.setId !== setId || attempt.mode !== "scramble") continue;
    if (attempt.at < from || attempt.at >= to) continue;
    count++;
    if (!attempt.missed) clean++;
  }
  return { attempts: count, clean };
}

export type SessionEntry = { caseId: string; execMs: number; missed: boolean };

/**
 * A sitting in three figures: how many attempts, the mean of the clean ones, and up to
 * three cases to go over again, the missed first and then the slowest by their slowest
 * attempt.
 */
export function sessionSummary(entries: readonly SessionEntry[]): {
  count: number;
  mean: number | null;
  slowest: string[];
} {
  const clean = entries.filter((entry) => !entry.missed);
  const worst = new Map<string, { missed: boolean; ms: number }>();
  for (const entry of entries) {
    const was = worst.get(entry.caseId);
    worst.set(entry.caseId, {
      missed: (was?.missed ?? false) || entry.missed,
      ms: Math.max(was?.ms ?? 0, entry.missed ? 0 : entry.execMs),
    });
  }
  const slowest = [...worst.entries()]
    .sort(([, a], [, b]) => Number(b.missed) - Number(a.missed) || b.ms - a.ms)
    .slice(0, 3)
    .map(([caseId]) => caseId);
  return {
    count: entries.length,
    mean:
      clean.length === 0
        ? null
        : clean.reduce((sum, entry) => sum + entry.execMs, 0) / clean.length,
    slowest,
  };
}

/** What was shown, newest last, and the one on screen. */
export type DrillWalk<T> = { items: readonly T[]; at: number };
const WALK = 20;

/** A newly drawn one: whatever stood ahead of the one on screen goes. */
export function walkPush<T>(walk: DrillWalk<T>, item: T): DrillWalk<T> {
  const items = [...walk.items.slice(0, walk.at + 1), item].slice(-WALK);
  return { items, at: items.length - 1 };
}
/** The one before, or null at the first. */
export function walkBack<T>(walk: DrillWalk<T>): DrillWalk<T> | null {
  return walk.at > 0 ? { ...walk, at: walk.at - 1 } : null;
}
/** The one after, or null at the newest (the next is then drawn). */
export function walkForward<T>(walk: DrillWalk<T>): DrillWalk<T> | null {
  return walk.at < walk.items.length - 1 ? { ...walk, at: walk.at + 1 } : null;
}
