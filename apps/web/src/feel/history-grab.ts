/**
 * A finger that takes the phone's last times and pulls them up (DESIGN.md section 8, *The
 * whole session on a phone*). The pull starts on the strip, before the whole session's
 * sheet exists: this module keeps the finger from its first touch, says when it has gone
 * up far enough to be a pull (`onClaim`, which opens the sheet), and hands its moves to
 * the sheet once the sheet has mounted (`takeGrab`). Moves made in between (the sheet's
 * code still loading) are kept, so the sheet starts where the finger is, not where it was.
 */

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
  /** The last moves, for the speed at release. */
  history: GrabSample[];
  /** Set by the sheet that takes the pull over. */
  onMove?: ((y: number) => void) | undefined;
  onEnd?: ((cancelled: boolean) => void) | undefined;
}

let current: Grab | null = null;
/** The claimed pull, until the sheet takes it: it may have ended before the sheet came. */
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
  grab.history.push({ y: touch.clientY, t: performance.now() });
  if (grab.history.length > 6) grab.history.shift();
  grab.onMove?.(touch.clientY);
}

function onEnd(event: TouchEvent) {
  const grab = current;
  if (!grab || !finger(event, grab.id)) return;
  finish(event.type === "touchcancel");
}

function finish(cancelled: boolean) {
  const grab = current;
  current = null;
  claim = null;
  document.removeEventListener("touchmove", onMove);
  document.removeEventListener("touchend", onEnd);
  document.removeEventListener("touchcancel", onEnd);
  if (!grab) return;
  grab.ended = true;
  if (grab.claimed) grab.onEnd?.(cancelled);
}

/**
 * Keeps a finger that came down on the strip; `onClaim` runs once it has gone up far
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
    history: [{ y: touch.clientY, t: performance.now() }],
  };
  startX = touch.clientX;
  claim = onClaim;
  // Moves are only held back once they are a pull: until then the page keeps them.
  document.addEventListener("touchmove", onMove, { passive: false });
  document.addEventListener("touchend", onEnd, { passive: true });
  document.addEventListener("touchcancel", onEnd, { passive: true });
}

/**
 * The claimed pull, for the sheet that opened on it, once: it may still be under way or
 * have ended (`ended`) while the sheet was on its way. Null when there is none.
 */
export function takeGrab(): Grab | null {
  const grab = handed;
  handed = null;
  return grab;
}

/** The finger's speed over its last moves, in px per ms (down positive). */
export function speedOf(history: readonly GrabSample[], now: number): number {
  const last = history[history.length - 1];
  // A finger that stopped before it lifted throws nothing.
  if (!last || now - last.t > 80) return 0;
  const first = history.find(({ t }) => last.t - t <= 80) ?? last;
  const span = last.t - first.t;
  return span > 0 ? (last.y - first.y) / span : 0;
}
