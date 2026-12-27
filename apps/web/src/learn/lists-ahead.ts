import { loadTrainerSet, type SetId } from "@cubehaus/algs/trainer";

/** The set Practice's button went on with last, kept on the device. */
const KEY = "cubehaus.practice.set";

/** Practice reads this set's list before it can draw its first screen. */
export function noteListed(set: SetId): void {
  try {
    localStorage.setItem(KEY, set);
  } catch {
    /* The list then comes after the attempts, as it did the first time. */
  }
}

function listed(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/**
 * The lists of cases Practice's first screen is drawn from (go-on.ts, standing.ts), asked
 * for at once and beside its code: one after the other, each was a wait of its own.
 */
export function listsAhead(): void {
  for (const set of new Set(["oll", "pll", listed()]))
    if (set)
      // One that does not come is asked for again by the screen itself.
      void (async () => loadTrainerSet(set as SetId))().catch(() => {});
}
