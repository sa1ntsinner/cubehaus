import type { MenuId } from "../menu-visibility";
import { moreChoices } from "./cube-sets";
import { parseTrainersRoute, tabOf } from "./route";

const key = "cubehaus.practice.last";
export function resumeRoute(hash: string | null, hidden: readonly MenuId[]) {
  const match = hash?.match(
    /^#\/trainers\/([a-z0-9-]+)\/practice(?:\/([a-z-]+))?(?:\/([a-z-]+))?$/,
  );
  if (!hash || !match || hash.length > 120) return null;
  const [, item, part, group] = match;
  const { id, way, set, group: named } = parseTrainersRoute(hash);
  if (id === "cross" && item !== "cross") return null;
  if ((hidden as readonly string[]).includes(tabOf(id))) return null;
  if (id === "more" && (!set || !moreChoices(hidden).includes(set)))
    return null;
  if (id === "f2l" && set?.startsWith("ls-") && hidden.includes("ls"))
    return null;
  if (part && part !== way && part !== named) return null;
  if (group && group !== named) return null;
  if (id === "cross" && part && part !== "pair" && part !== "cross")
    return null;
  return hash;
}
/**
 * An exercise under one address, so it is listed once: the cross's short address is the
 * cross alone, and a set of ways without its way is on its way to one (Trainers.tsx).
 */
const whole = (hash: string): string | null =>
  hash === "#/trainers/cross/practice"
    ? `${hash}/cross`
    : /^#\/trainers\/(pll|oll|f2l)\/practice$/.test(hash)
      ? null
      : hash;
/** The exercises used last, the newest first, each once. */
const RECENT = "cubehaus.practice.recent";
const KEPT = 8;
function stored(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    const all = Array.isArray(list) ? list : [];
    // An older build kept one, on the plate `Continue`.
    const last = localStorage.getItem(key);
    return [
      ...new Set(
        [...all, last].flatMap((each) =>
          typeof each === "string" ? (whole(each) ?? []) : [],
        ),
      ),
    ];
  } catch {
    return [];
  }
}
export const recentPractice = (hidden: readonly MenuId[]) =>
  stored().filter((hash) => resumeRoute(hash, hidden) !== null);
/** How often each was opened: what keeps its place among the first screen's four. */
const USED = "cubehaus.practice.used";
/** Those four, in the places they stand in. */
const PLACES = "cubehaus.practice.places";
function readKept<T>(at: string, empty: T): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(at) ?? "null");
    return value && typeof value === "object" ? (value as T) : empty;
  } catch {
    return empty;
  }
}
/**
 * The exercises of the first screen: the ones the person goes to, each always in its own
 * place. Another takes a place only when it was opened more often than the one standing
 * there, so a single visit moves nothing; `offered` fill the places nobody has earned.
 */
export function practicePlaces(
  offered: readonly string[],
  hidden: readonly MenuId[],
): string[] {
  const used = readKept<Record<string, number>>(USED, {});
  const recent = recentPractice(hidden);
  // Of a build that did not count, an exercise used is one opened once.
  const times = (route: string) =>
    used[route] ?? (recent.includes(route) ? 1 : 0);
  const before = readKept<unknown[]>(PLACES, []).filter(
    (each): each is string =>
      typeof each === "string" && resumeRoute(each, hidden) !== null,
  );
  const places = [
    ...new Set([
      ...(before.length > 0 ? before : recent.slice(0, offered.length)),
      ...offered,
    ]),
  ].slice(0, offered.length);
  for (const route of recent) {
    if (places.includes(route)) continue;
    // The least used gives way; of those used alike, the one standing last.
    let least = places.length - 1;
    for (let i = least; i >= 0; i--)
      if (times(places[i] as string) < times(places[least] as string))
        least = i;
    if (times(route) > times(places[least] as string)) places[least] = route;
  }
  try {
    localStorage.setItem(PLACES, JSON.stringify(places));
  } catch {
    /* They stand by their counts alone. */
  }
  return places;
}
export function rememberPractice(route: string, hidden: readonly MenuId[]) {
  const hash = whole(route);
  if (!hash || !resumeRoute(hash, hidden)) return;
  try {
    const used = readKept<Record<string, number>>(USED, {});
    const was = used[hash] ?? (stored().includes(hash) ? 1 : 0);
    localStorage.setItem(USED, JSON.stringify({ ...used, [hash]: was + 1 }));
    localStorage.setItem(
      RECENT,
      JSON.stringify(
        [hash, ...stored().filter((each) => each !== hash)].slice(0, KEPT),
      ),
    );
    localStorage.removeItem(key);
  } catch {
    /* The exercises are still listed without it. */
  }
}
