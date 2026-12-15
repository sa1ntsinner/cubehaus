import type { TrainSet } from "../train-state";
import { isMoreSet, isWay, type Way, waysFor } from "./cube-sets";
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
  "xcross",
  "pair",
  "pll",
  "oll",
  "coll",
  "more",
  "slow",
];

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
  if (item === "coll")
    return { id: "coll", mode, set: "coll", way: "cube", group };
  if (isMoreSet(item))
    return { id: "more", mode, set: item, way: "cube", group };
  if (item === "more")
    return { id: "more", mode, set: null, way: "cube", group };
  const id = trainerIds.includes(item as TrainerId)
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
