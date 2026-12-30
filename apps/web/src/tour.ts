/**
 * The first-run tour (screens/Tour.tsx): a few steps that point at the real timer and
 * name what nobody finds alone. Shown once to a new person on this device, and again
 * from Settings › Shortcuts, the command palette or the help sheet.
 *
 * Seen is kept per device, under the key the first-run pictures used: someone who closed
 * those has seen the first run, and the account sync already leaves the key on the device
 * (packages/sync deviceKeys). The steps differ by device (a phone's swipes, a desktop's
 * keys), so a phone and a desktop each show theirs once; a device signing into an account
 * with solves is not new anyway.
 */

export const TOUR_KEY = "cubehaus.welcome";

/** How the device is worked: a finger (swipes, holds) or keys and a pointer that hovers. */
export type TourInput = "touch" | "keys";

export type TourStepId =
  | "start"
  | "swipe"
  | "scramble"
  | "penalty"
  | "stats"
  | "session"
  | "commands";

/**
 * The steps, most useful and least obvious first after the start. A touch screen tries the
 * time's swipes on a demo time; a keyboard tries the penalty keys on one. Hover is a
 * pointer's alone, swipes a finger's alone.
 */
export function tourSteps(input: TourInput): readonly TourStepId[] {
  return input === "touch"
    ? ["start", "swipe", "scramble", "stats", "session"]
    : ["start", "scramble", "penalty", "stats", "session", "commands"];
}

export interface FirstRunFacts {
  /** The tour (or the earlier first-run pictures) was closed on this device. */
  seen: boolean;
  /** This device has timed a solve. */
  started: boolean;
  solves: number;
  sessions: number;
}

/** Nobody has used the app on this device yet. */
export function isNewPerson(facts: FirstRunFacts): boolean {
  return (
    !facts.seen && !facts.started && facts.solves === 0 && facts.sessions <= 1
  );
}

/**
 * The tour opens by itself for a new person over a timer it can point at: not over a
 * typed entry, and not for an event without a timed attempt.
 */
export function showTourAtStart(
  facts: FirstRunFacts & { typing: boolean; timed: boolean },
): boolean {
  return isNewPerson(facts) && !facts.typing && facts.timed;
}

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readTourSeen(storage: Store | null): boolean {
  try {
    return storage?.getItem(TOUR_KEY) === "seen";
  } catch {
    return false;
  }
}

export function markTourSeen(storage: Store | null): void {
  try {
    storage?.setItem(TOUR_KEY, "seen");
  } catch {
    // A full or closed store: the tour may come back once, nothing else.
  }
}

/**
 * The tour's way in on the timer (screens/TourEntry.tsx): offered to someone who skipped
 * the tour at the start, until they take it, finish it or put the offer away. Kept per
 * device next to the tour's own key.
 */
export const TOUR_ENTRY_KEY = "cubehaus.tour-entry";

export type TourEntry = "waiting" | "done";

export function readTourEntry(storage: Store | null): TourEntry | null {
  try {
    const value = storage?.getItem(TOUR_ENTRY_KEY);
    return value === "waiting" || value === "done" ? value : null;
  } catch {
    return null;
  }
}

export function writeTourEntry(storage: Store | null, value: TourEntry): void {
  try {
    storage?.setItem(TOUR_ENTRY_KEY, value);
  } catch {
    // A full or closed store: the offer may stay or go with the page, nothing else.
  }
}

/** The step a press leads to: past the last one, the tour is done; back stops at the first. */
export function stepAfter(
  index: number,
  length: number,
  direction: 1 | -1,
): number | "done" {
  const next = index + direction;
  if (next >= length) return "done";
  return Math.max(0, next);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Size {
  width: number;
  height: number;
}

export interface CardPlace {
  x: number;
  y: number;
  maxHeight?: number;
  side: "below" | "above" | "beside" | "centre";
}

/** Space kept to the screen's edges, and between the card and the part it points at. */
const EDGE = 16;
const GAP = 14;

/**
 * Where the step's card stands: under the part it points at when the part is in the top
 * half and there is room, over it otherwise, beside it when neither fits, and in the
 * middle when there is nothing to point at. Always whole on the screen.
 */
export function placeCard(
  target: Box | null,
  card: Size,
  view: Size,
  scroll = false,
): CardPlace {
  const clampX = (x: number) =>
    Math.round(
      Math.min(
        Math.max(x, EDGE),
        Math.max(EDGE, view.width - EDGE - card.width),
      ),
    );
  const clampY = (y: number) =>
    Math.round(
      Math.min(
        Math.max(y, EDGE),
        Math.max(EDGE, view.height - EDGE - card.height),
      ),
    );
  if (!target)
    return {
      x: Math.round((view.width - card.width) / 2),
      y: Math.round((view.height - card.height) / 2),
      side: "centre",
    };
  const centredX = clampX(target.x + target.width / 2 - card.width / 2);
  const below = target.y + target.height + GAP;
  const above = target.y - GAP - card.height;
  const fitsBelow = below + card.height <= view.height - EDGE;
  const fitsAbove = above >= EDGE;
  const topHalf = target.y + target.height / 2 < view.height / 2;
  if (fitsBelow && (topHalf || !fitsAbove))
    return { x: centredX, y: Math.round(below), side: "below" };
  if (fitsAbove) return { x: centredX, y: Math.round(above), side: "above" };
  // Neither: beside it, on the side with more room, if the card fits there.
  const left = target.x - GAP - card.width;
  const right = target.x + target.width + GAP;
  const y = clampY(target.y + target.height / 2 - card.height / 2);
  if (right + card.width <= view.width - EDGE && view.width - right >= target.x)
    return { x: Math.round(right), y, side: "beside" };
  if (left >= EDGE) return { x: Math.round(left), y, side: "beside" };
  if (right + card.width <= view.width - EDGE)
    return { x: Math.round(right), y, side: "beside" };
  const roomBelow = view.height - (target.y + target.height);
  // A phone can scroll the instructions within the larger free strip.
  const available = Math.floor(Math.max(roomBelow, target.y) - EDGE - GAP);
  if (scroll && available >= 96 && available + GAP < card.height)
    return {
      x: centredX,
      y: roomBelow >= target.y ? Math.round(below) : EDGE,
      maxHeight: available,
      side: roomBelow >= target.y ? "below" : "above",
    };
  return {
    x: centredX,
    y: clampY(roomBelow >= target.y ? below : above),
    side: roomBelow >= target.y ? "below" : "above",
  };
}
