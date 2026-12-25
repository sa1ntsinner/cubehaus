import type { TimerState } from "@cubehaus/timer";

/**
 * Whether an attempt is under way, for everything that could open over the timer (DESIGN.md
 * section 18a, *Never in the way of timing*). From the press that begins an attempt until
 * the clock stops the screen is the timer's: nothing opens, and a press already waiting to
 * become something else (a long press, a pull of the last times, a swipe) ends there
 * without acting.
 *
 * The timer says so as it changes (useTimer.ts), before anything is drawn, so a touch or a
 * timeout between the change and the next render meets it already.
 */
export type AttemptStage =
  | "rest"
  /** A press from rest, armed or not, that may still turn out to be a swipe of the time. */
  | "hold"
  /** Inspection, or the clock running. */
  | "on";

/**
 * The finger that stopped the clock comes down where it lay to begin the next attempt. This
 * long after it has lifted what opens there is the timer's ground (input/touch.ts): no tap,
 * long press, pull or swipe of its own. A stop by a key, a cube or a timer leaves no finger
 * on the glass, and none of this.
 */
const AFTER_STOP_MS = 1000;
/**
 * The time and the scramble open nothing, and +2 or Delete is often meant at once: their
 * swipes wait only for the other hand, from the stop itself, whatever made it.
 */
export const SWIPE_AFTER_STOP_MS = 700;

let stage: AttemptStage = "rest";
let stoppedAt = Number.NEGATIVE_INFINITY;
const waiting = new Set<{ from: "hold" | "on"; end: () => void }>();

export function attemptStage(
  state: Pick<TimerState, "phase" | "holdStartedAt" | "inspectionStartedAt">,
): AttemptStage {
  if (state.phase === "stopped") return "rest";
  if (state.phase === "idle")
    return state.holdStartedAt === null ? "rest" : "hold";
  // Armed from rest, at once with no hold time: until it lets go it can still be a swipe.
  return (state.phase === "holding" || state.phase === "ready") &&
    state.inspectionStartedAt === null
    ? "hold"
    : "on";
}

const reaches = (now: AttemptStage, from: "hold" | "on") =>
  now === "on" || now === from;

export function setAttempt(next: AttemptStage): void {
  const was = stage;
  if (next === was) return;
  stage = next;
  for (const { from, end } of [...waiting])
    if (reaches(next, from) && !reaches(was, from))
      // One that fails keeps neither the others nor the timer from going on.
      try {
        end();
      } catch (error) {
        console.error(error);
      }
}

/** A finger stopped the clock at `at`; said again as that finger lifts. */
export function noteStop(at: number): void {
  stoppedAt = at;
}

/** The moment after a stop, when the hand is back for the next attempt. */
export function justStopped(at = performance.now()): boolean {
  return at - stoppedAt < AFTER_STOP_MS;
}

/** An attempt is under way: nothing may open. */
export function attemptOn(from: "hold" | "on" = "hold"): boolean {
  return reaches(stage, from);
}

/** No attempt, and none that has only just ended: a long press or a pull may begin. */
export function settled(at = performance.now()): boolean {
  return stage === "rest" && !justStopped(at);
}

/** Runs `end` whenever an attempt begins; returns what stops that. */
export function onAttempt(
  end: () => void,
  from: "hold" | "on" = "hold",
): () => void {
  const entry = { from, end };
  waiting.add(entry);
  return () => {
    waiting.delete(entry);
  };
}
