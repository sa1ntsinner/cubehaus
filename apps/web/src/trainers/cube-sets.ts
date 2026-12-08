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

export type Way = "recognise" | "cube";
export const WAYS: readonly Way[] = ["recognise", "cube"];
export const isWay = (value: string): value is Way =>
  value === "recognise" || value === "cube";
