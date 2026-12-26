import type { TimerPhase } from "@cubehaus/timer";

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

/** What the line under the time says to someone new, or nothing. */
export type FirstCue = "letGo" | "overTime" | "hold" | "press";

/**
 * The one line of the first solves. After {@link LEARN_SOLVES} it says nothing at all,
 * the armed moment included.
 */
export function firstCue(at: {
  solvesTimed: number;
  /** The timer has the screen: no sheet over it, no field for typed times. */
  free: boolean;
  phase: TimerPhase;
  inspecting: boolean;
  displayMs: number;
  /** The start is still to be walked, on a device whose keys time the solve. */
  keys: boolean;
  hasSolves: boolean;
  inspectionOff: boolean;
}): FirstCue | undefined {
  if (at.solvesTimed >= LEARN_SOLVES || !at.free) return undefined;
  if (at.phase === "ready") return "letGo";
  if (at.inspecting) {
    // Past 17 s a start still times the solve, and it is saved as DNF.
    if (at.displayMs >= 17_000) return "overTime";
    // The count says it is inspection; the line says only what to do (2026-12-02).
    return at.keys ? "hold" : undefined;
  }
  if (!at.keys || at.hasSolves) return undefined;
  if (at.phase === "holding" || at.inspectionOff) return "hold";
  return at.phase === "idle" || at.phase === "stopped" ? "press" : undefined;
}
