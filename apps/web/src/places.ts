import { EVERYTHING, WORST_ROUTE } from "./learn/routes";
import { PRACTICE, practiceParents } from "./trainers/practice-stack";

/**
 * The place an address is in: the tabs of one screen (Settings' sections, the lists of the
 * sets, the exercises' row) are one place, whatever address each has. A set's short set is
 * a screen of its own, over the list it was started from, and so is Find under what was
 * opened from it.
 */
function placeOf(route: string): string {
  if (/^#\/settings(\/(?!account)[^/]+)?$/.test(route)) return "#/settings";
  if (/^#\/train(\/(?!paste)[^/]+(\/learn)?)?$/.test(route)) return "#/train";
  if (route === EVERYTHING || route === WORST_ROUTE) return route;
  if (route.startsWith(`${PRACTICE}/`) && route !== `${PRACTICE}/`)
    return `${PRACTICE}/`;
  return route;
}
/** Two addresses of one screen: from one to the other nobody has gone anywhere. */
export const samePlace = (a: string, b: string): boolean =>
  placeOf(a) === placeOf(b);

/**
 * The levels that hold a screen (DESIGN.md section 17c, *The way back*), outermost first,
 * for a screen opened cold by its address: it came from nowhere, so its way back is the
 * place it belongs to. A screen opened inside the app goes back to where it was opened
 * instead (navigation.ts). The timer's own places (Practice, Today, Progress,
 * Settings, Competition, the profile) stand on the timer alone.
 */
export function parentsOf(route: string): string[] {
  if (route.startsWith("#/train/") || route.startsWith(`${PRACTICE}/`))
    return practiceParents(route);
  if (route === "#/weak") return [PRACTICE];
  const [, section] =
    /^(#\/settings\/[^/]+)\/(?:device|shown|sizes|about)$/.exec(route) ?? [];
  if (section) return [section];
  if (/^#\/settings\/account(\/|$)/.test(route)) return ["#/settings"];
  if (route === "#/profile/edit" || route === "#/people") return ["#/profile"];
  if (/^#\/u\/[^/]+$/.test(route)) return ["#/profile", "#/people"];
  if (/^#\/rooms(\/(?!practice$)[^/]*)?$/.test(route)) return ["#/competition"];
  return [];
}
