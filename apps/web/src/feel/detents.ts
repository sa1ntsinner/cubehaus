/**
 * The stops of a sheet that a finger pulls up from the foot (DESIGN.md section 8, *The
 * whole session on a phone*): put away, about half the screen, and the whole screen. A
 * sheet's place is its top edge, `top`, in px from the top of the screen: the higher it
 * stands, the more of it shows. Letting go chooses the stop a flick would carry it to,
 * not only the nearest one to where it was let go (Apple's projection).
 */
import { projection } from "./spring";

export type Stop = "away" | "half" | "full";

export interface Stops {
  /** The top edge at each stop, px from the top of the screen. */
  away: number;
  half: number;
  full: number;
}

/** Half a screen of solves: the half stop shows this share of the screen's height. */
export const HALF_SHARE = 0.5;

/**
 * The stops for a screen `height` px tall whose top `inset` px are the system's (the
 * status bar, the island).
 */
export function stopsFor(height: number, inset: number): Stops {
  const full = Math.max(0, inset);
  return {
    away: height,
    half: Math.max(full, Math.round(height * (1 - HALF_SHARE))),
    full,
  };
}

/** Above the full stop the sheet gives less and less, as a list does at its end. */
export function rubberTop(top: number, stops: Stops, size: number): number {
  if (top >= stops.full) return top;
  const over = stops.full - top;
  const c = 0.55;
  return stops.full - (over * size * c) / (size + c * over);
}

/** Stops from the top down. */
const DEPTH: Record<Stop, number> = { full: 0, half: 1, away: 2 };

/**
 * Where a sheet let go at `top`, moving at `velocity` px per ms (down positive), comes to
 * rest: the stop nearest to where the flick is heading. Putting it away takes a clear
 * intent, a hard flick down or a drop into the last quarter above the foot, so a short slow
 * pull up from the strip opens it rather than falling back.
 *
 * `from`, the stop the finger took it from: a pull that went down never settles above that
 * stop, nor above a lower stop it went past, and one let go in the last quarter puts it
 * away, however slow the finger read at the end.
 */
export function stopAfter(
  top: number,
  velocity: number,
  stops: Stops,
  from?: Stop,
): Stop {
  const heading = top + projection(velocity, 0.99);
  const lastQuarter = stops.half + (stops.away - stops.half) * 0.75;
  let stop: Stop;
  if (heading > lastQuarter) stop = "away";
  // A hard flick down that would carry it past half puts it away from the top too.
  else if (velocity >= FLICK && heading > stops.half) stop = "away";
  else stop = heading < (stops.full + stops.half) / 2 ? "full" : "half";
  if (from === undefined || top <= stops[from]) return stop;
  let floor: Stop = from;
  if (top >= stops.half && DEPTH[floor] < DEPTH.half) floor = "half";
  if (top > lastQuarter) floor = "away";
  return DEPTH[stop] < DEPTH[floor] ? floor : stop;
}

/** A flick down this fast, in px per ms, means away. */
export const FLICK = 1.8;

/** A tap on the handle: the next stop up, and from the top back to half. */
export function nextStop(stop: Stop): Stop {
  return stop === "half" ? "full" : "half";
}

/** How much of the way from put away to half the sheet stands: the dim follows it. */
export function shown(top: number, stops: Stops): number {
  const span = stops.away - stops.half;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (stops.away - top) / span));
}
