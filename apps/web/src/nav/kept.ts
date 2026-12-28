import { parentsOf } from "../places";
import {
  DESTINATIONS,
  type Destination,
  destinationOf,
  FIRST,
  isFirst,
  keptLevels,
} from "./destinations";

/** Where each place was left, for as long as the tab lives: a reload keeps it. */
const KEY = "cubehaus.nav.left";
type Left = Partial<Record<Destination, readonly string[]>>;

function readLeft(): Left {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
    if (!kept || typeof kept !== "object") return {};
    const left: Left = {};
    for (const place of DESTINATIONS) {
      const levels = (kept as Record<string, unknown>)[place];
      if (
        Array.isArray(levels) &&
        levels.length > 0 &&
        levels.every(
          (route) =>
            typeof route === "string" && destinationOf(route) === place,
        )
      )
        left[place] = levels as string[];
    }
    return left;
  } catch {
    return {};
  }
}

/** Notes where its place is now, after every change of address. */
export function noteLeft(way: readonly string[]): void {
  const levels = keptLevels(way);
  const [first] = levels;
  if (first === undefined) return;
  const left = readLeft();
  left[destinationOf(first)] = levels;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(left));
  } catch {
    // Without storage a place opens at its first screen.
  }
}

/**
 * The levels a place opens on: as it was left, its first screen always under them, so Back
 * stays in the place and only then leads to the timer.
 */
export function levelsOf(place: Destination): readonly string[] {
  const levels = readLeft()[place];
  const [lowest] = levels ?? [];
  if (!levels || lowest === undefined) return [FIRST[place]];
  if (isFirst(lowest)) return levels;
  const under = parentsOf(lowest).filter(
    (route) => destinationOf(route) === place,
  );
  const base =
    under[0] !== undefined && isFirst(under[0]) ? [] : [FIRST[place]];
  return [...base, ...under, ...levels];
}
