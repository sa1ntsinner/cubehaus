/**
 * The first minute (DESIGN.md section 7, *The first solves*): until a device has timed a
 * few solves, the inspection count says what it is and the armed moment says to let go.
 * A device that timed solves before this existed counts as having learnt.
 */
export const LEARN_KEY = "cubehaus.learning";
/** Solves after which the words go for good. */
export const LEARN_SOLVES = 5;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Solves timed on this device so far, up to {@link LEARN_SOLVES}. */
export function readLearned(startedBefore: boolean): number {
  const stored = Number(storage()?.getItem(LEARN_KEY) ?? Number.NaN);
  if (Number.isFinite(stored))
    return Math.min(LEARN_SOLVES, Math.max(0, stored));
  return startedBefore ? LEARN_SOLVES : 0;
}

export function writeLearned(count: number): void {
  try {
    storage()?.setItem(LEARN_KEY, String(Math.min(LEARN_SOLVES, count)));
  } catch {
    // A full or closed store: the words go with this launch.
  }
}
