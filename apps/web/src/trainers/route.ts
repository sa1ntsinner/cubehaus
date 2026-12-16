import type { TrainSet } from "../train-state";
import { isF2lSet, isMoreSet, isWay, type Way, waysFor } from "./cube-sets";
import type { TrainerId } from "./words";

/**
 * The trainers' addresses (DESIGN.md section 14c), read in one place for the screen and
 * the activity record alike: `#/trainers/<id>/<practice|guide>`, and for the algorithm
 * sets drilled on the real cube the set itself in place of the id
 * (`#/trainers/f2l-left/practice`), PLL and OLL with the way to train after the mode
 * (`#/trainers/pll/practice/cube`, the time attack `#/trainers/pll/practice/attack`, `#/trainers/oll/practice/attack`), and PLL recognised or met on the cube in one group of
 * views with the group after the way (`#/trainers/pll/practice/recognise/epll`,
 * `#/trainers/pll/practice/cube/epll`); Cross with what is
 * trained after the mode (`#/trainers/cross/practice/pair`). An address that names no trainer, such as the dock's
 * `#/trainers`, is the first one, Cross, as the screen shows it. No React here.
 */
export const trainerIds: readonly TrainerId[] = [
  "cross",
  "f2l",
  "pll",
  "oll",
  "more",
  "slow",
];

/**
 * The parts of a stage, a row under the tabs (2026-12-16, owner: fewer trainers, related
 * ones together): Cross holds the cross and the xcross, F2L its cases on the cube, free
 * slots, the keyhole, the order of the pairs and the first pair's tracking. A part keeps
 * its own address (`#/trainers/xcross/practice`, `#/trainers/pair/practice`), so the
 * attempts, the goals and the links into it are unchanged.
 */
export type Stage =
  | "cross"
  | "xcross"
  | "cases"
  | "free"
  | "keyhole"
  | "first"
  | "track";
export const CROSS_STAGES: readonly Stage[] = ["cross", "xcross"];
export const F2L_STAGES: readonly Stage[] = [
  "first",
  "free",
  "keyhole",
  "cases",
  "track",
];
/** The F2L parts that are its own screen (F2l.tsx), named after `f2l/<mode>/`. */
export type F2lPart = "first" | "free" | "keyhole" | "cases";
export const isF2lPart = (value: string): value is F2lPart =>
  value === "first" ||
  value === "free" ||
  value === "keyhole" ||
  value === "cases";

/**
 * PLL and OLL for one hand are the hand setting of PLL's and OLL's drill on the cube
 * (2026-12-16): each hand keeps its own set, so its cases and results stay its own.
 */
export type Hand = "two" | "oh-left" | "oh-right";
export const HANDS: readonly Hand[] = ["two", "oh-left", "oh-right"];
export const isHand = (value: string): value is Hand =>
  (HANDS as readonly string[]).includes(value);
const OH_SETS = {
  "oh-pll": ["pll", "oh-left"],
  "oh-pll-right": ["pll", "oh-right"],
  "oh-oll": ["oll", "oh-left"],
  "oh-oll-right": ["oll", "oh-right"],
} as const;
type OhSet = keyof typeof OH_SETS;
const isOhSet = (value: string): value is OhSet => value in OH_SETS;
/** The set PLL or OLL is drilled with for a hand. */
export const handSet = (id: "pll" | "oll", hand: Hand): TrainSet =>
  hand === "two"
    ? id
    : (`oh-${id}${hand === "oh-right" ? "-right" : ""}` as TrainSet);
/** The hand a set is drilled with: two for any set that is not one-handed. */
export const handOf = (set: string): Hand =>
  isOhSet(set) ? OH_SETS[set][1] : "two";
/** The tab a trainer's page lights. */
export const tabOf = (id: TrainerId): TrainerId =>
  id === "xcross"
    ? "cross"
    : id === "pair"
      ? "f2l"
      : id === "coll"
        ? "more"
        : id;
/** The part a route is on, within its tab; null where the tab has no parts. */
export function stageOf(route: TrainersRoute): Stage | null {
  if (route.id === "cross") return "cross";
  if (route.id === "xcross") return "xcross";
  if (route.id === "pair") return "track";
  if (route.id !== "f2l") return null;
  return route.group && isF2lPart(route.group) ? route.group : "cases";
}

export type TrainerMode = "practice" | "guide";

export type TrainersRoute = {
  /** The tab that is lit. */
  id: TrainerId;
  mode: TrainerMode;
  /** The set drilled or recognised, for the algorithm tabs; null for `more` not yet named. */
  set: TrainSet | null;
  /** PLL and OLL: the way named in the address, if it names one. */
  way: Way | null;
  /**
   * What the address names after the way to train, as written (the screen knows its own
   * words and takes an unknown one for none); null where it names none. PLL recognised
   * or on the cube: the group of views. Cross: `cross` or `pair` (the cross with its first pair).
   */
  group: string | null;
};

export function parseTrainersRoute(hash: string): TrainersRoute {
  const [, , item = "", modeWord, wayWord, groupWord] = hash.split("/");
  const mode: TrainerMode = modeWord === "guide" ? "guide" : "practice";
  const named = wayWord && isWay(wayWord) ? wayWord : null;
  if (item === "pll" || item === "oll") {
    const way = named && waysFor(item).includes(named) ? named : null;
    const group =
      item === "pll" &&
      mode === "practice" &&
      (way === "recognise" || way === "cube") &&
      groupWord
        ? groupWord
        : null;
    return { id: item, mode, set: item, way, group };
  }
  const group = null;
  // F2L: its own parts after the mode (`#/trainers/f2l/practice/first`), or a set of its
  // Cases part drilled on the cube (`#/trainers/f2l-left/practice`).
  if (item === "f2l" && wayWord && isF2lPart(wayWord))
    return { id: "f2l", mode, set: null, way: null, group: wayWord };
  // F2L's Cases on the base, every slot together (F2lDrill.tsx): `f2l/<mode>/cases`. A
  // slot's own address is that slot's drill on the cube with a named case first (Weak
  // spots, Which case?), as Algorithms drills it.
  if (isF2lSet(item))
    return { id: "f2l", mode, set: item, way: "cube", group: "cases" };
  // One-handed PLL and OLL: PLL's or OLL's drill on the cube, with that hand.
  if (isOhSet(item))
    return {
      id: OH_SETS[item][0],
      mode,
      set: item,
      way: "cube",
      group: null,
    };
  if (isMoreSet(item))
    return { id: "more", mode, set: item, way: "cube", group };
  if (item === "more")
    return { id: "more", mode, set: null, way: "cube", group };
  // The parts with addresses of their own are trainers too, though not tabs.
  const id = [...trainerIds, "xcross", "pair"].includes(item)
    ? (item as TrainerId)
    : "cross";
  // Cross names what is trained after the mode: `#/trainers/cross/practice/pair`.
  const part =
    item === "cross" && mode === "practice" && wayWord ? wayWord : null;
  return { id, mode, set: null, way: null, group: part };
}

/** The set a route drills on the real cube, or null where it drills none. */
export function cubeSetOf(hash: string): TrainSet | null {
  const route = parseTrainersRoute(hash);
  return route.mode === "practice" && route.way === "cube" ? route.set : null;
}
