import { isLearns } from "../learn/routes";
import { samePlace } from "../places";
import { parseTrainersRoute } from "../trainers/route";

/** The app's five places, always in this order (DESIGN.md section 17h). */
export const DESTINATIONS = [
  "timer",
  "practice",
  "progress",
  "compete",
  "settings",
] as const;
export type Destination = (typeof DESTINATIONS)[number];

/** The first screen of each. */
export const FIRST: Record<Destination, string> = {
  timer: "#/",
  practice: "#/trainers",
  progress: "#/progress",
  compete: "#/competition",
  settings: "#/settings",
};

/** The place an address belongs to; the timer for one that shows it. */
export function destinationOf(route: string): Destination {
  if (/^#\/(trainers|train)(\/|$)/.test(route)) return "practice";
  if (route === "#/today" || route === "#/weak") return "practice";
  if (route === "#/progress" || route.startsWith("#/progress/"))
    return "progress";
  // Solving with a cube that times itself is the timer's, whatever its address.
  if (route === "#/rooms/practice") return "timer";
  if (/^#\/(competition|rooms|people|u)(\/|$)/.test(route)) return "compete";
  if (/^#\/(settings|profile|gear)(\/|$)/.test(route)) return "settings";
  return "timer";
}

/** An exercise, by whatever address its trainer is opened: all of them but their guides. */
const isExercise = (route: string) =>
  route.startsWith("#/trainers/") &&
  !isLearns(route) &&
  parseTrainersRoute(route).mode === "practice";

/**
 * A screen where something is under way: a drill, a run of cases, a room, the smart cube's
 * room. A phone's foot is that screen's own there, and it is no place to be brought back to.
 */
export function isActivity(route: string): boolean {
  return (
    isExercise(route) ||
    route === "#/trainers/worst" ||
    /^#\/train\/[^/]+\/drill(\/|$)/.test(route) ||
    /^#\/train\/[^/]+\/learn\/i\//.test(route) ||
    /^#\/rooms\/[^/]+$/.test(route)
  );
}

/**
 * What a place is come back to: its own levels at the end of the way gone, without what was
 * under way there. Nothing for a screen a link of another place led to. A level inside a screen has its screen's address and is left out too.
 */
export function keptLevels(way: readonly string[]): string[] {
  const here = way.at(-1);
  if (here === undefined) return [];
  const place = destinationOf(here);
  if (place === "timer") return [];
  const levels: string[] = [];
  for (const passed of [...way].reverse()) {
    // A mailed link and a provider's answer are used once: what stays is the account.
    const route = passed.startsWith("#/settings/account/")
      ? "#/settings/account"
      : passed;
    const its = destinationOf(route);
    // Come to by a link out of another place: a visit, which goes back there.
    if (its !== place && its !== "timer") return [];
    if (its !== place) break;
    if (!isActivity(route) && levels[0] !== route) levels.unshift(route);
  }
  // The plan for the day opened on its own (its key, a link) is no place in Practice to
  // come back to: only from Practice is it one of its levels.
  return levels[0] === "#/today" ? [] : levels;
}

/** Whether an address is its place's first screen, whichever of its sections is open. */
export const isFirst = (route: string): boolean =>
  samePlace(route, FIRST[destinationOf(route)]);
