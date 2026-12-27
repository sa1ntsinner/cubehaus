import { lessonOf } from "../pair-lesson";

/**
 * The levels of Practice (DESIGN.md section 17c, *The way back*). It is one place: its
 * first screen holds the parts of the solve and everything else there is; a part holds its
 * groups, its cases and its short set. A case opened by a link stands on its list, and the
 * list, like an exercise, on Practice.
 */
export const PRACTICE = "#/trainers";
/** Its two sections; the bare address opens the one left last. */
export const SECTIONS = ["learn", "exercises"] as const;
export type SectionId = (typeof SECTIONS)[number];
export const sectionRoute = (section: SectionId) => `${PRACTICE}/${section}`;
/** The section an address names; null for the bare one, undefined for another screen. */
export function sectionAt(route: string): SectionId | null | undefined {
  if (route === PRACTICE || route === `${PRACTICE}/`) return null;
  return SECTIONS.find((section) => route === sectionRoute(section));
}
const LEARN = sectionRoute("learn");
/** The sets beside the solve's own, on a page of theirs. */
export const SETS = `${PRACTICE}/sets`;
/** OLL and PLL are drilled in several ways: a page of their own names them. */
const REVIEWED = ["oll", "pll"] as const;
export type Reviewed = (typeof REVIEWED)[number];
export const isReviewed = (set: string): set is Reviewed =>
  (REVIEWED as readonly string[]).includes(set);
/** Where a set is drilled: its page of drills, or its one drill at once. */
export const reviewRoute = (set: string) =>
  isReviewed(set) ? `${PRACTICE}/review/${set}` : `${PRACTICE}/${set}/practice`;
/** The page an exercise stands on: a set's drills, their guide with them. */
function drillParents(route: string): string[] {
  const [, , item = ""] = route.split("/");
  if (isReviewed(item)) {
    const drills = [LEARN, listRoute(item), reviewRoute(item)];
    // A screen of PLL's lesson stands on the lesson.
    const lesson = `${PRACTICE}/${item}/guide`;
    return route.startsWith(`${lesson}/`) ? [...drills, lesson] : drills;
  }
  if (item === "all") return [PRACTICE];
  if (item === "sets") return [LEARN];
  if (item === "review") {
    const [, , , set = ""] = route.split("/");
    return [LEARN, listRoute(set)];
  }
  // F2L from a scramble is a set's drill, and its other exercises are exercises.
  const exercise =
    ["cross", "xcross", "pair", "slow"].includes(item) ||
    /^#\/trainers\/f2l\/[^/]+\//.test(route);
  return exercise ? [sectionRoute("exercises")] : [LEARN, listRoute(item)];
}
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
  if (sectionAt(route) !== undefined) return [];
  if (route.startsWith(`${PRACTICE}/`)) return drillParents(route);
  const paste = /^#\/train\/paste(?:\/([^/]+)\/([^/]+))?$/.exec(route);
  if (paste) {
    const [, set, id] = paste;
    if (!set || !id) return [LEARN];
    return GROUPED.includes(set)
      ? [LEARN, listRoute(set)]
      : [LEARN, listRoute(set), caseRoute(set, null, decodeURIComponent(id))];
  }
  const lesson = lessonOf(route);
  if (lesson) return [LEARN, listRoute(lesson.set)];
  const found = CASE.exec(route);
  if (found) {
    const [, set = "", , group = null] = found;
    if (routeCase(route) === null) return [LEARN];
    const lists = [LEARN, listRoute(set)];
    if (group !== null) lists.push(listRoute(set, group));
    return lists;
  }
  // An idea of F2L and a step of the cross stand on their part's page.
  const lessonIn = /^#\/train\/(f2l\/learn\/i|cross\/drill)\//.exec(route)?.[1];
  if (lessonIn) return [LEARN, listRoute(lessonIn.split("/")[0] as string)];
  const [, grouped] = GROUP.exec(route) ?? [];
  if (!grouped) return [LEARN];
  // The short set of a group stands on the group's own list; one of a word is no group.
  const [, , , mode, group = null] = route.split("/");
  return mode === "drill" &&
    !/^(new|learning|known|slow|missed)$/.test(group ?? "")
    ? [LEARN, listRoute(grouped), listRoute(grouped, group)]
    : [LEARN, listRoute(grouped)];
}

/** The set, or the part, an address is about, if it names one. */
export const routeSet = (route: string): string | null =>
  /^#\/train\/(?!paste)([^/]+)/.exec(route)?.[1] ??
  /^#\/trainers\/(?:review\/)?(oll|pll)(?:\/guide)?$/.exec(route)?.[1] ??
  null;
