/**
 * The parts of an algorithm drill that outlive one attempt: the walk back through what
 * was shown, and a sitting's summary. A day's count of drills is the goals' `drillsOn`
 * (goals/count.ts). One drill serves Algorithms › Drill and Trainers › On the cube, so
 * both read and write the same attempts (DESIGN.md section 14a).
 */

export type SessionEntry = { caseId: string; execMs: number; missed: boolean };

/** So many clean attempts before one is called slow, and so far over their median. */
const ENOUGH = 5;
const SLOW = 1.2;

/**
 * A sitting in three figures: how many attempts, the mean of the clean ones, and up to
 * three cases to go over again, the missed first and then the slowest. A case is judged by
 * its newest attempt, so one done well since is over, and nothing is named only because
 * something has to be last.
 */
export function sessionSummary(entries: readonly SessionEntry[]): {
  count: number;
  mean: number | null;
  slowest: string[];
} {
  const clean = entries
    .filter((entry) => !entry.missed)
    .map((entry) => entry.execMs)
    .sort((a, b) => a - b);
  const mid = clean.length >> 1;
  const usual =
    clean.length % 2
      ? (clean[mid] as number)
      : ((clean[mid - 1] ?? 0) + (clean[mid] ?? 0)) / 2;
  const newest = new Map(entries.map((entry) => [entry.caseId, entry]));
  const slowest = [...newest.values()]
    .filter(
      ({ missed, execMs }) =>
        missed || (clean.length >= ENOUGH && execMs > usual * SLOW),
    )
    .sort(
      (a, b) =>
        Number(b.missed) - Number(a.missed) ||
        (a.missed ? 0 : b.execMs - a.execMs),
    )
    .slice(0, 3)
    .map(({ caseId }) => caseId);
  return {
    count: entries.length,
    mean:
      clean.length === 0
        ? null
        : clean.reduce((sum, ms) => sum + ms, 0) / clean.length,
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
