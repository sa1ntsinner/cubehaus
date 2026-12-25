/**
 * A finger that takes a phone's card of last times and pulls it up (DESIGN.md section 8,
 * *Past solves*). The pull starts on the card, before the list it opens into exists: this
 * module keeps the finger from its first touch, says when it has gone up far enough to be a
 * pull (`onClaim`, which opens the list), and hands its moves over once the list has
 * mounted (`takeGrab`). Moves made in between (its code still loading) are kept, so the
 * list starts where the finger is, not where it was.
 */

import { onAttempt } from "../input/attempt";

/** How far a finger moves before a pull is a pull and not a tap. */
export const CLAIM_PX = 10;

export interface GrabSample {
  y: number;
  t: number;
}

export interface Grab {
  id: number;
  /** Where the finger came down. */
  startY: number;
  /** Where it is now. */
  y: number;
  claimed: boolean;
  ended: boolean;
  cancelled: boolean;
  /** The last moves, for the speed at release. */
  history: GrabSample[];
  /** When the finger lifted (`stampOf`), once it has. */
  endedAt?: number | undefined;
  /** Set by the list that takes the pull over. */
  onMove?: ((y: number) => void) | undefined;
  onEnd?: ((cancelled: boolean, at: number) => void) | undefined;
}

let current: Grab | null = null;
/** The claimed pull, until the list takes it: it may have ended before the list came. */
let handed: Grab | null = null;
let claim: (() => void) | null = null;
let startX = 0;

function finger(event: TouchEvent, id: number): Touch | undefined {
  return [...event.changedTouches].find(({ identifier }) => identifier === id);
}

function onMove(event: TouchEvent) {
  const grab = current;
  if (!grab) return;
  const touch = finger(event, grab.id);
  if (!touch) return;
  if (event.touches.length > 1) {
    finish(true);
    return;
  }
  const dy = touch.clientY - grab.startY;
  const dx = touch.clientX - startX;
  if (!grab.claimed) {
    // Sideways, or down: not a pull of the times.
    if (Math.abs(dx) > CLAIM_PX && Math.abs(dx) > Math.abs(dy)) {
      finish(true);
      return;
    }
    if (dy > CLAIM_PX) {
      finish(true);
      return;
    }
    if (-dy < CLAIM_PX || -dy < Math.abs(dx)) return;
    grab.claimed = true;
    handed = grab;
    claim?.();
  }
  event.preventDefault();
  grab.y = touch.clientY;
  grab.history.push({ y: touch.clientY, t: stampOf(event) });
  if (grab.history.length > 8) grab.history.shift();
  grab.onMove?.(touch.clientY);
}

function onEnd(event: TouchEvent) {
  const grab = current;
  if (!grab || !finger(event, grab.id)) return;
  finish(event.type === "touchcancel", stampOf(event));
}

function finish(cancelled: boolean, at = performance.now()) {
  const grab = current;
  current = null;
  claim = null;
  document.removeEventListener("touchmove", onMove);
  document.removeEventListener("touchend", onEnd);
  document.removeEventListener("touchcancel", onEnd);
  if (!grab) return;
  grab.cancelled = cancelled;
  grab.ended = true;
  grab.endedAt = at;
  if (grab.claimed) grab.onEnd?.(cancelled, at);
}

/**
 * Keeps a finger that came down on the card; `onClaim` runs once it has gone up far
 * enough to be a pull. A finger already kept, or a second one, ends the first.
 */
export function startGrab(event: TouchEvent, onClaim: () => void): void {
  const touch = event.changedTouches[0];
  if (current) finish(true);
  handed = null;
  if (!touch || event.touches.length !== 1) return;
  current = {
    id: touch.identifier,
    startY: touch.clientY,
    y: touch.clientY,
    claimed: false,
    ended: false,
    cancelled: false,
    history: [{ y: touch.clientY, t: stampOf(event) }],
  };
  startX = touch.clientX;
  claim = onClaim;
  // Moves are only held back once they are a pull: until then the page keeps them.
  document.addEventListener("touchmove", onMove, { passive: false });
  document.addEventListener("touchend", onEnd, { passive: true });
  document.addEventListener("touchcancel", onEnd, { passive: true });
}

/**
 * The claimed pull, for the list that opened on it, once: it may still be under way or
 * have ended (`ended`) while the list was on its way. Null when there is none.
 */
export function takeGrab(): Grab | null {
  const grab = handed;
  handed = null;
  return grab;
}

// An attempt began under another finger: the pull is over and opens nothing.
onAttempt(() => {
  handed = null;
  if (current) finish(true);
});

/** The span of moves the speed at release is read over, in ms. */
export const SPEED_SPAN_MS = 80;
/** No farther back than this, in ms: older moves say nothing about the flick. */
const SPEED_REACH_MS = 160;
/** A finger that lifts this long after its last move had stopped, in ms. */
const STILL_MS = 80;

/**
 * When an event happened, in the clock of `performance.now()`: the event's own stamp, so a
 * busy page that handles a move late does not make the finger look slower than it was.
 */
export function stampOf(event: Event): number {
  return event.timeStamp > 0 ? event.timeStamp : performance.now();
}

/**
 * The finger's speed over its last moves, in px per ms (down positive), at `now`, when it
 * lifted. Moves reach the page a frame at a time (every 16 to 50 ms), so the speed is read
 * from the last move back to the newest move at least `SPEED_SPAN_MS` older (no more than
 * `SPEED_REACH_MS`): over one short gap a single step of a coarse screen reads far too slow
 * or too fast. A last move that went nowhere, close behind the one before it, is the lift's
 * echo and is left out.
 */
export function speedOf(history: readonly GrabSample[], now: number): number {
  let samples = history;
  const n = samples.length;
  const [before, end] = [samples[n - 2], samples[n - 1]];
  if (before && end && end.y === before.y && end.t - before.t < 16)
    samples = samples.slice(0, -1);
  const last = samples[samples.length - 1];
  // A finger that stopped before it lifted throws nothing.
  if (!last || now - last.t > STILL_MS) return 0;
  let first = last;
  for (let i = samples.length - 2; i >= 0; i--) {
    const sample = samples[i] as GrabSample;
    if (last.t - sample.t > SPEED_REACH_MS) break;
    first = sample;
    if (last.t - sample.t >= SPEED_SPAN_MS) break;
  }
  const span = last.t - first.t;
  return span > 0 ? (last.y - first.y) / span : 0;
}
