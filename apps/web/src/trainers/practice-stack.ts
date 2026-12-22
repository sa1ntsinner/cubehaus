import {
  backToTimer,
  backWithin,
  levelHere,
  noteRoute,
  openLevel,
} from "../navigation";
import { lessonOf } from "../pair-lesson";

/**
 * The way back through the practice area (DESIGN.md section 17c, *The way back*): a drilled
 * case stands on the case, the case on its list, the list and every exercise on Practice,
 * and Practice on the screen the person came from. Each step is an entry of the history of
 * its own, so the way back on the screen, the swipe from the left edge, the browser's Back
 * and Escape all take the same single step, and none of them drops the person at the timer.
 *
 * A screen reached by a shorter way (a link to a case, the timer's button for Algorithms)
 * gets the entries it should stand on as it opens. No React here.
 */
export const PRACTICE = "#/trainers";
/** navigation.ts keeps a level's name under this key of the entry's state. */
const LEVEL = "cubehausLevel";

type Level =
  | "home"
  | "list"
  | "group"
  | "case"
  | "drill"
  | "paste"
  | "exercise";
export type Step = { level: Level; route: string };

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

/** The steps from Practice down to an address; null for one outside the practice area. */
export function stepsTo(route: string): Step[] | null {
  const home: Step = { level: "home", route: PRACTICE };
  if (route === PRACTICE || route === `${PRACTICE}/`) return [home];
  if (route.startsWith(`${PRACTICE}/`))
    return [home, { level: "exercise", route }];
  if (route !== "#/train" && !route.startsWith("#/train/")) return null;
  const list = (set: string): Step[] => [
    home,
    { level: "list", route: listRoute(set) },
  ];
  const paste = /^#\/train\/paste(?:\/([^/]+)\/([^/]+))?$/.exec(route);
  if (paste) {
    const [, set, id] = paste;
    const under: Step[] =
      !set || !id
        ? [home, { level: "list", route: "#/train" }]
        : GROUPED.includes(set)
          ? list(set)
          : [
              ...list(set),
              {
                level: "case",
                route: caseRoute(set, null, decodeURIComponent(id)),
              },
            ];
    return [...under, { level: "paste", route }];
  }
  const lesson = lessonOf(route);
  if (lesson) return [...list(lesson.set), { level: "case", route }];
  const found = CASE.exec(route);
  if (found) {
    const [, set = "", mode, group = null] = found;
    const id = routeCase(route);
    if (id === null) return [home, { level: "list", route }];
    const steps = list(set);
    if (group !== null)
      steps.push({ level: "group", route: listRoute(set, group) });
    if (mode === "learn") return [...steps, { level: "case", route }];
    return [
      ...steps,
      { level: "case", route: caseRoute(set, group, id) },
      { level: "drill", route },
    ];
  }
  const [, grouped] = GROUP.exec(route) ?? [];
  if (grouped) return [...list(grouped), { level: "group", route }];
  return [home, { level: "list", route }];
}

const timer = (route: string) =>
  route === "" || route === "#" || route === "#/";

const put = (route: string, win: Window) =>
  win.history.replaceState(win.history.state, "", route);
const mark = (level: Level, win: Window) =>
  win.history.replaceState(
    { ...(win.history.state as object | null), [LEVEL]: level },
    "",
  );

/**
 * Heard as an address opens, before App.tsx marks its entry (`left`: the address left, or
 * null as the page loads). Puts under it the steps that are missing. True when Practice
 * itself had to be put there: it then leads back to where the person came from.
 */
export function standOnSteps(
  left: string | null,
  next: string,
  depthLeft: number,
  win: Window = window,
): boolean {
  const steps = stepsTo(next);
  const here = steps?.at(-1);
  if (!steps || !here || steps.length < 2) return false;
  // An entry that was opened before (Back, Forward, a reload, a tab of the same screen)
  // stands on what it stood on.
  if (levelHere(win) !== null) return false;
  if (left === null) {
    if (noteRoute(null, "over", 0, win) > 0) return false;
  } else if (win.history.state !== null) return false;

  const from = left === null ? null : stepsTo(left);
  const under = from?.at(-1);
  let at = -1;
  if (from && under) {
    at = steps.findIndex(
      (step, i) =>
        i < steps.length - 1 &&
        step.level === under.level &&
        (step.level === "home" || step.route === under.route),
    );
    // From a screen beside it: Back goes to that screen.
    if (at < 0) return false;
  }
  const [first, ...rest] = steps.slice(at + 1);
  if (!first) return false;
  put(first.route, win);
  if (left !== null)
    noteRoute(timer(left) ? "timer" : "over", "over", depthLeft, win);
  if (first.level !== "home") mark(first.level, win);
  for (const step of rest) {
    openLevel(step.level, win);
    put(step.route, win);
  }
  return first.level === "home";
}

/** One step back, whatever the entry in view was opened by. */
export function backInPractice(win: Window = window): void {
  if (levelHere(win) !== null) {
    win.history.back();
    return;
  }
  const parent = stepsTo(win.location.hash)?.at(-2);
  if (parent) backWithin(parent.route, win);
  else backToTimer(win);
}
