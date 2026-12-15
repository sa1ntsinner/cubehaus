import type { TrainSet } from "../train-state";

/**
 * The sets behind `More`, in the order of Algorithms' puzzles: everything Algorithms
 * drills with a scramble beyond PLL, OLL and COLL. OLLCP is left to Algorithms, where
 * its 331 cases are chosen a group at a time.
 */
export const MORE_SETS: readonly TrainSet[] = [
  "f2l",
  "f2l-left",
  "f2l-back",
  "f2l-back-left",
  "ls-right",
  "ls-front",
  "cmll",
  "oh-pll",
  "oh-pll-right",
  "oh-oll",
  "oh-oll-right",
  "two-oll",
  "two-pbl",
  "two-cll",
  "two-adj",
  "two-diag",
  "four-parity",
  "four-l2c",
  "four-l2e",
  "five-l2c",
  "five-l2e",
];
export const isMoreSet = (value: string): value is TrainSet =>
  (MORE_SETS as readonly string[]).includes(value);

/**
 * How PLL and OLL are trained: named at a look, met on the cube, or all in a row; PLL
 * also predicted from the OLL before it (2026-12-15).
 */
export type Way = "recognise" | "cube" | "attack" | "predict";
export const WAYS: readonly Way[] = ["recognise", "cube", "attack", "predict"];
export const isWay = (value: string): value is Way =>
  (WAYS as readonly string[]).includes(value);
const OLL_WAYS: readonly Way[] = ["recognise", "cube", "attack"];
/** The ways a set offers: PLL all four, OLL all but the prediction. */
export const waysFor = (set: "pll" | "oll"): readonly Way[] =>
  set === "pll" ? WAYS : OLL_WAYS;
/** A way the set offers, for its remembered choice. */
export const wayOf =
  (set: "pll" | "oll") =>
  (value: string): value is Way =>
    isWay(value) && waysFor(set).includes(value);
