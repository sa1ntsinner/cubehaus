import { lessonOf } from "../pair-lesson";

/**
 * The levels of Algorithms and Practice (DESIGN.md section 17c, *The way back*). They are
 * two places, each with its own picture on the timer: Algorithms holds a set's list, its
 * groups, a case and the case's own drill; Practice holds the exercises. Neither holds the
 * other. A case opened by a link stands on its list, an exercise on Practice.
 */
export const PRACTICE = "#/trainers";
export const listRoute = (set: string, group: string | null = null) =>
  `#/train/${set}/learn${group === null ? "" : `/${group}`}`;
/** An open case's own address, so a reload or a copied link opens it again. */
export const caseRoute = (
  set: string,
  group: string | null,
  id: string,
  mode: "learn" | "drill" = "learn",
) =>
  `#/train/${set}/${mode}/${group === null ? "" : `${group}/`}c/${encodeURIComponent(id)}`;

/** The sets whose first list is groups (screens/grouped-sets.ts), and a group's address. */
const GROUPED: readonly string[] = ["ollcp", "vls", "zbll"];
const GROUP = /^#\/train\/(ollcp|vls|zbll)\/[^/]+\/[a-z\d-]+$/;
const CASE = /^#\/train\/([^/]+)\/(learn|drill)\/(?:([a-z\d-]+)\/)?c\/([^/]+)$/;

/** The case an address opens or drills on its own, if it names one. */
export function routeCase(route: string): string | null {
  const id = CASE.exec(route)?.[4];
  if (!id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return null;
  }
}

/** The addresses a screen of Algorithms or Practice stands on, the outermost first. */
export function practiceParents(route: string): string[] {
  if (route.startsWith(`${PRACTICE}/`))
    return route === `${PRACTICE}/` ? [] : [PRACTICE];
  const paste = /^#\/train\/paste(?:\/([^/]+)\/([^/]+))?$/.exec(route);
  if (paste) {
    const [, set, id] = paste;
    if (!set || !id) return ["#/train"];
    return GROUPED.includes(set)
      ? [listRoute(set)]
      : [listRoute(set), caseRoute(set, null, decodeURIComponent(id))];
  }
  const lesson = lessonOf(route);
  if (lesson) return [listRoute(lesson.set)];
  const found = CASE.exec(route);
  if (found) {
    const [, set = "", mode, group = null] = found;
    const id = routeCase(route);
    if (id === null) return [];
    const lists = [listRoute(set)];
    if (group !== null) lists.push(listRoute(set, group));
    return mode === "learn" ? lists : [...lists, caseRoute(set, group, id)];
  }
  const [, grouped] = GROUP.exec(route) ?? [];
  return grouped ? [listRoute(grouped)] : [];
}

/** The set an address of Algorithms is about, if it names one. */
export const routeSet = (route: string): string | null =>
  /^#\/train\/(?!paste)([^/]+)/.exec(route)?.[1] ?? null;
