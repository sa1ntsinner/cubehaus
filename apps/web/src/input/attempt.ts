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
/**
 * Where the clock is run by hand off the timer (a room, Smart cube practice), what stands
 * after a stop goes on at a press: it sends the result or brings the next scramble. A key
 * or a touch this soon is the same hand, or the other one coming down to stop as well.
 */
export const REST_MS = 500;
/** A finger that stopped the clock and has not lifted by then has lost its end. */
const LOST_MS = 10_000;

let stage: AttemptStage = "rest";
let stoppedAt = Number.NEGATIVE_INFINITY;
/** The fingers of the stop that are still on the glass: both thumbs may have made it. */
const stopping = new Set<number>();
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

/** The clock was stopped at `at`, by `finger` if it was one: until it lifts it lies there. */
export function noteStop(at: number, finger?: number): void {
  stoppedAt = at;
  stopping.clear();
  if (finger !== undefined) stopping.add(finger);
}

/** The other hand came down with it: the moment lasts until its finger has lifted too. */
export function joinStop(finger: number): void {
  stopping.add(finger);
}

/** A finger of the stop lifted; with none named, all of them have. */
export function noteLift(at: number, finger?: number): void {
  if (finger === undefined ? stopping.size === 0 : !stopping.has(finger))
    return;
  if (finger === undefined) stopping.clear();
  else stopping.delete(finger);
  stoppedAt = Math.max(stoppedAt, at);
}

/** Their ends never came, and say nothing of when they lifted. */
export function forgetFingers(): void {
  stopping.clear();
}

/** The moment after a stop, when the hand is back for the next attempt. */
export function justStopped(
  at = performance.now(),
  within = AFTER_STOP_MS,
): boolean {
  return at - stoppedAt < (stopping.size > 0 ? LOST_MS : within);
}

/**
 * Off the timer's own screen, after a pointer stopped the clock: its click presses nothing
 * of what came in its place, nor does a finger that lands within `REST_MS` of the lift of
 * the finger that made it. What is tapped meanwhile does not put the end of that rest off.
 * A mouse has no other hand: its next press counts.
 */
export function quietAfterStop(
  stop: Pick<PointerEvent, "timeStamp" | "pointerId" | "pointerType">,
  target: EventTarget = window,
): void {
  const mouse = stop.pointerType === "mouse";
  noteStop(stop.timeStamp, mouse ? undefined : stop.pointerId);
  const off = () => {
    target.removeEventListener("click", click, { capture: true });
    target.removeEventListener("pointerdown", down, { capture: true });
    target.removeEventListener("pointerup", up, { capture: true });
    target.removeEventListener("pointercancel", up, { capture: true });
    target.removeEventListener("touchend", lifted, { capture: true });
    target.removeEventListener("touchcancel", lifted, { capture: true });
  };
  const down = (event: Event) => {
    const { timeStamp, pointerType, isPrimary } = event as PointerEvent;
    // The result took the clock's place, and the lift may have gone to the clock, which is
    // no longer in the page. A first finger down says that no other is on the glass.
    if (isPrimary) forgetFingers();
    if (pointerType === "mouse" || !justStopped(timeStamp, REST_MS)) off();
  };
  const up = (event: Event) =>
    noteLift(event.timeStamp, (event as PointerEvent).pointerId);
  // The touch events count the fingers. `lostpointercapture` is no lift here: it comes
  // as the clock leaves the page, with the finger still down.
  const lifted = (event: Event) => {
    if ((event as TouchEvent).touches?.length === 0) noteLift(event.timeStamp);
  };
  const click = (event: Event) => {
    // No pointer: Enter on a button, or a screen reader's press.
    if ((event as MouseEvent).detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
  };
  target.addEventListener("click", click, { capture: true });
  target.addEventListener("pointerdown", down, { capture: true });
  target.addEventListener("pointerup", up, { capture: true });
  target.addEventListener("pointercancel", up, { capture: true });
  target.addEventListener("touchend", lifted, { capture: true });
  target.addEventListener("touchcancel", lifted, { capture: true });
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
