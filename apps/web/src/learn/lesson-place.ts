import type { CrossTask } from "./cross-steps";
import type { Said } from "./know";
import type { CrossStep, IdeaId } from "./parts";

/**
 * Where a lesson was left (DESIGN.md section 14c): an idea of F2L or a step of the cross
 * opens again at the thing the person was on, after Back, a reload or a day. Kept on the
 * device; losing it only starts that lesson from its first case, and no answer is in it.
 */
export type LessonId = IdeaId | CrossStep;
export type Place = {
  /** What is left, by its key in the lesson; a cross keeps the moves it was drawn with. */
  left: { key: string; task?: CrossTask }[];
  /** What was skipped on the way: it is behind, and did not go right. */
  skipped?: readonly string[];
  /** The first of them was just missed: it is shown before it is asked for again. */
  missed: boolean;
  /** The lesson was the next step when it was begun, and not opened again by hand. */
  path: boolean;
  at: number;
};
const KEY = "cubehaus.lesson.";

export function keepPlace(id: LessonId, place: Place | null) {
  try {
    if (place) localStorage.setItem(KEY + id, JSON.stringify(place));
    else localStorage.removeItem(KEY + id);
  } catch {
    // Then the lesson starts from its first case.
  }
}

/** The place kept, unless one of its things was marked New since: that starts it anew. */
export function readPlace(
  id: LessonId,
  said: ReadonlyMap<string, Said>,
  things: readonly string[],
): Place | null {
  try {
    const place = JSON.parse(localStorage.getItem(KEY + id) ?? "null") as
      | Place
      | null
      | undefined;
    if (!place || !Array.isArray(place.left)) return null;
    const anew = things.some((thing) => {
      const word = said.get(thing);
      return word?.as === "new" && word.at > place.at;
    });
    return anew ? null : place;
  } catch {
    return null;
  }
}

/** A set as it was left: that day's, for what is asked for today is not tomorrow's. */
export type SetPlace = {
  /** All of it in its order, and how often each has gone right in it. */
  items: { key: string; right: number }[];
  /** What is left, the one asked for now first. */
  left: string[];
  skipped: readonly string[];
  /** The first of what is left was just missed. */
  missed: boolean;
  at: number;
};
const SET_KEY = "cubehaus.set.";

export function keepSet(id: string, place: SetPlace | null) {
  try {
    if (place) localStorage.setItem(SET_KEY + id, JSON.stringify(place));
    else localStorage.removeItem(SET_KEY + id);
  } catch {
    // Then the set is drawn anew.
  }
}

/**
 * The set left half way since `from`, unless one of its cases was marked by hand since, or
 * the results do not have what went right in it: they were deleted, or are another person's.
 */
export function readSet(
  id: string,
  from: number,
  markedAt: (key: string) => number | undefined,
  /** How often it went right that day by the results. */
  rightOf: (key: string) => number,
): SetPlace | null {
  try {
    const place = JSON.parse(localStorage.getItem(SET_KEY + id) ?? "null") as
      | SetPlace
      | null
      | undefined;
    return place &&
      Array.isArray(place.items) &&
      Array.isArray(place.left) &&
      place.left.length > 0 &&
      place.at >= from &&
      place.items.every(
        ({ key, right }) =>
          (markedAt(key) ?? 0) <= place.at &&
          (right <= rightOf(key) || place.skipped.includes(key)),
      )
      ? place
      : null;
  } catch {
    return null;
  }
}
