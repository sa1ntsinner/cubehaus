import { lessonOf } from "../pair-lesson";

/**
 * The levels of Practice (DESIGN.md section 17c, *The way back*). It is one place: its
 * first screen holds the parts of the solve and everything else there is; a part holds its
 * groups, its cases and its short set. A case opened by a link stands on its list, and the
 * list, like an exercise, on Practice.
 */
export const PRACTICE = "#/trainers";
export const listRoute = (set: string, group: string | null = null) =>
  `#/train/${set}/learn${group === null ? "" : `/${group}`}`;
/** An open case's own address, so a reload or a copied link opens it again. */
export const caseRoute = (set: string, group: string | null, id: string) =>
  `#/train/${set}/learn/${group === null ? "" : `${group}/`}c/${encodeURIComponent(id)}`;

/** The sets whose first list is groups (screens/grouped-sets.ts), and a group's address. */
const GROUPED: readonly string[] = ["ollcp", "vls", "zbll"];
const GROUP = /^#\/train\/(ollcp|vls|zbll)\/[^/]+\/[a-z\d-]+$/;
const CASE = /^#\/train\/([^/]+)\/(learn|drill)\/(?:([a-z\d-]+)\/)?c\/([^/]+)$/;

/** The case an address opens, if it names one (`drill/c/` in an older build's). */
export function routeCase(route: string): string | null {
  const id = CASE.exec(route)?.[4];
  if (!id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return null;
  }
}

/** The addresses a screen of Practice stands on, the outermost first. */
export function practiceParents(route: string): string[] {
  // An older build's Algorithms: the first screen itself (learn/routes.ts `aliasOf`).
  if (route === "#/train/") return [];
  if (route.startsWith(`${PRACTICE}/`))
    return route === `${PRACTICE}/` ? [] : [PRACTICE];
  const paste = /^#\/train\/paste(?:\/([^/]+)\/([^/]+))?$/.exec(route);
  if (paste) {
    const [, set, id] = paste;
    if (!set || !id) return [PRACTICE];
    return GROUPED.includes(set)
      ? [PRACTICE, listRoute(set)]
      : [
          PRACTICE,
          listRoute(set),
          caseRoute(set, null, decodeURIComponent(id)),
        ];
  }
  const lesson = lessonOf(route);
  if (lesson) return [PRACTICE, listRoute(lesson.set)];
  const found = CASE.exec(route);
  if (found) {
    const [, set = "", , group = null] = found;
    if (routeCase(route) === null) return [PRACTICE];
    const lists = [PRACTICE, listRoute(set)];
    if (group !== null) lists.push(listRoute(set, group));
    return lists;
  }
  // An idea of F2L and a step of the cross stand on their part's page.
  const lessonIn = /^#\/train\/(f2l\/learn\/i|cross\/drill)\//.exec(route)?.[1];
  if (lessonIn) return [PRACTICE, listRoute(lessonIn.split("/")[0] as string)];
  const [, grouped] = GROUP.exec(route) ?? [];
  if (!grouped) return [PRACTICE];
  // The short set of a group stands on the group's own list; one of a word is no group.
  const [, , , mode, group = null] = route.split("/");
  return mode === "drill" && !/^(new|learning|known)$/.test(group ?? "")
    ? [PRACTICE, listRoute(grouped), listRoute(grouped, group)]
    : [PRACTICE, listRoute(grouped)];
}

/** The set, or the part, an address is about, if it names one. */
export const routeSet = (route: string): string | null =>
  /^#\/train\/(?!paste)([^/]+)/.exec(route)?.[1] ?? null;
