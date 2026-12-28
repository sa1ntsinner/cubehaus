import { groupIn, type TrainSet } from "../train-state";
import { PLL_BOOK } from "../trainers/pll-book";
import {
  caseRoute,
  isReviewed,
  listRoute,
  PRACTICE,
  type Reviewed,
  SETS,
  type SectionId,
  sectionAt,
  sectionRoute,
} from "../trainers/practice-stack";
import { isOnly, type Only } from "./know";
import { type CrossStep, type IdeaId, isCrossStep, isIdea } from "./parts";
import { ROUTE_SETS } from "./sets";

/**
 * The addresses of Practice (DESIGN.md section 14c). They are the ones the app always
 * had, so every link, bookmark, widget and copied lesson of an older build opens the
 * thing it named: the exercises keep theirs, a set's list and a case keep theirs, and
 * the two old drills of Algorithms are the short set of that set.
 */
export const EVERYTHING = `${PRACTICE}/all`;
/** Find opened inside a set: that set's cases first. */
export const findRoute = (set: string) => `${EVERYTHING}/${set}`;

export type RunRoute =
  | { kind: "cross"; step: CrossStep | null }
  | { kind: "idea"; idea: IdeaId }
  | {
      kind: "set";
      set: TrainSet;
      group: string | null;
      /** Only these cases: chosen over the part's cases. */
      only: Only | null;
      /** What OLL or PLL is, on its first case. */
      lesson?: boolean;
    };

export type LearnRoute =
  /** `section` is null for the bare address: the one left last. */
  | { screen: "home"; section: SectionId | null }
  | { screen: "everything"; set: TrainSet | null }
  | { screen: "cross" }
  | { screen: "review"; set: Reviewed }
  | { screen: "run"; of: RunRoute };

/** The short set of a part, of one of its groups, or of the cases chosen over them. */
export const runRoute = (
  set: TrainSet,
  group: string | null,
  only: Only | null = null,
): string =>
  ["#/train", set, "drill", only, group]
    .filter((each) => each !== null)
    .join("/");

const isSet = (value: string | undefined): value is TrainSet =>
  ROUTE_SETS.includes(value as TrainSet);

/** The screen of Practice an address opens, or null for a set's page or an exercise. */
export function learnRoute(route: string): LearnRoute | null {
  const section = sectionAt(route);
  if (section !== undefined) return { screen: "home", section };
  const [, place, set, mode, word, last] = route.split("/");
  if (route === EVERYTHING || route.startsWith(`${EVERYTHING}/`))
    return { screen: "everything", set: isSet(mode) ? mode : null };
  if (place === "trainers" && set === "review" && mode && isReviewed(mode))
    return { screen: "review", set: mode };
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
        group: groupIn(set, isOnly(word) ? last : word),
        only: isOnly(word) ? word : null,
      },
    };
  return null;
}

/** First screens of older builds: the worst cases of every set, and the sets to go over. */
const OLD_HOME =
  /^#\/(weak(\/.*)?|trainers\/(worst|mistakes|review(\/(?!(oll|pll)$).*)?))$/;
const OLD_CASE = /^#\/train\/([^/]+)\/drill\/(?:([a-z\d-]+)\/)?c\/([^/]+)$/;
export type Alias = {
  to: string;
  /** The case is opened to be tried at once. */
  tries?: string;
};
/** Whether an address under Practice is this folder's, one of an older build too. */
export const isLearns = (route: string) =>
  learnRoute(route) !== null || aliasOf(route) !== null;

/** Where an address of an older build leads now, when that is another one. */
export function aliasOf(route: string): Alias | null {
  // Algorithms opened on its last list; its place is on the first screen now.
  if (route === "#/train" || route === "#/train/" || OLD_HOME.test(route))
    return { to: PRACTICE };
  // The sets beside the solve's own had a page of theirs until 2026-12-28.
  if (route === SETS) return { to: sectionRoute("learn") };
  if (!PLL_BOOK && /^#\/trainers\/pll\/guide(\/|$)/.test(route))
    return { to: listRoute("pll") };
  const [, set, group, id] = OLD_CASE.exec(route) ?? [];
  if (set && id)
    return isSet(set)
      ? {
          to: caseRoute(set, group ?? null, decodeURIComponent(id)),
          tries: decodeURIComponent(id),
        }
      : { to: PRACTICE };
  // One's own algorithm for a case had a page until 2026-12-28; its field is the case's own.
  const [, of, own] = /^#\/train\/paste\/([^/]+)\/([^/]+)$/.exec(route) ?? [];
  if (of && own)
    return {
      to: isSet(of) ? caseRoute(of, null, decodeURIComponent(own)) : PRACTICE,
    };
  const [, place, named, mode] = route.split("/");
  if (place !== "train" || named === "paste" || named === "cross") return null;
  if (!isSet(named)) return { to: PRACTICE };
  return mode ? null : { to: listRoute(named) };
}
