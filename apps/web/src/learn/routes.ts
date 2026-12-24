import { groupIn, type TrainSet } from "../train-state";
import { caseRoute, listRoute, PRACTICE } from "../trainers/practice-stack";
import { isKnow, type Know } from "./know";
import { type CrossStep, type IdeaId, isCrossStep, isIdea } from "./parts";
import { ROUTE_SETS } from "./sets";

/**
 * The addresses of Practice (DESIGN.md section 14c). They are the ones the app always
 * had, so every link, bookmark, widget and copied lesson of an older build opens the
 * thing it named: the exercises keep theirs, a set's list and a case keep theirs, and
 * the two old drills of Algorithms are the short set of that set.
 */
export const EVERYTHING = `${PRACTICE}/all`;
export const WORST_ROUTE = `${PRACTICE}/worst`;

export type RunRoute =
  | { kind: "cross"; step: CrossStep | null }
  | { kind: "idea"; idea: IdeaId }
  | { kind: "worst" }
  | {
      kind: "set";
      set: TrainSet;
      group: string | null;
      worst: boolean;
      /** Only the cases of this word: chosen over the part's cases. */
      only: Know | null;
      /** What OLL or PLL is, on its first case. */
      lesson?: boolean;
    };

export type LearnRoute =
  | { screen: "home" }
  | { screen: "everything" }
  | { screen: "cross" }
  | { screen: "run"; of: RunRoute };

/** The short set of a part, of one of its groups, or of the cases of one word. */
export const runRoute = (
  set: TrainSet,
  group: string | null,
  only: Know | null = null,
): string =>
  ["#/train", set, "drill", only, group]
    .filter((each) => each !== null)
    .join("/");

const isSet = (value: string | undefined): value is TrainSet =>
  ROUTE_SETS.includes(value as TrainSet);

/** The screen of Practice an address opens, or null for a set's page or an exercise. */
export function learnRoute(route: string): LearnRoute | null {
  if (route === PRACTICE || route === `${PRACTICE}/`) return { screen: "home" };
  if (route === EVERYTHING) return { screen: "everything" };
  if (route === WORST_ROUTE) return { screen: "run", of: { kind: "worst" } };
  const [, place, set, mode, word, last] = route.split("/");
  if (place !== "train") return null;
  if (set === "cross") {
    if (mode !== "drill") return { screen: "cross" };
    return {
      screen: "run",
      of: { kind: "cross", step: word && isCrossStep(word) ? word : null },
    };
  }
  if (set === "f2l" && mode === "learn" && word === "i" && last && isIdea(last))
    return { screen: "run", of: { kind: "idea", idea: last } };
  if (
    (set === "oll" || set === "pll") &&
    mode === "learn" &&
    word === "i" &&
    last === set
  )
    return {
      screen: "run",
      of: {
        kind: "set",
        set,
        group: null,
        worst: false,
        only: null,
        lesson: true,
      },
    };
  if (isSet(set) && (mode === "drill" || mode === "review") && word !== "c")
    return {
      screen: "run",
      of: {
        kind: "set",
        set,
        group: groupIn(set, isKnow(word) ? last : word),
        worst: mode === "review",
        only: isKnow(word) ? word : null,
      },
    };
  return null;
}

const OLD_CASE = /^#\/train\/([^/]+)\/drill\/(?:([a-z\d-]+)\/)?c\/([^/]+)$/;
export type Alias = {
  to: string;
  /** The case is opened to be tried at once. */
  tries?: string;
};
/** Where an address of an older build leads now, when that is another one. */
export function aliasOf(route: string): Alias | null {
  // Algorithms opened on its last list; its place is on the first screen now.
  if (route === "#/train" || route === "#/train/") return { to: PRACTICE };
  const [, set, group, id] = OLD_CASE.exec(route) ?? [];
  if (set && id)
    return isSet(set)
      ? {
          to: caseRoute(set, group ?? null, decodeURIComponent(id)),
          tries: decodeURIComponent(id),
        }
      : { to: PRACTICE };
  const [, place, named, mode] = route.split("/");
  if (place !== "train" || named === "paste" || named === "cross") return null;
  if (!isSet(named)) return { to: PRACTICE };
  return mode ? null : { to: listRoute(named) };
}
