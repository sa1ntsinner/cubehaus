import { CUBES_3X3 as CUBES } from "./data/cubes-3x3";
import type { Drive, OwnCube } from "./stored";
import type { Cube } from "./types";

export * from "./stored";

export const cubeOf = (own: OwnCube): Cube | undefined =>
  CUBES.find(({ id }) => id === own.cube);

/** The cube's name, or null while the person has not said which it is. */
export const cubeNamed = (own: OwnCube): string | null =>
  cubeOf(own)?.model ?? own.name ?? null;

/** The factory settings that stand in the middle of the scale, so that they are a start. */
export const MIDDLE: readonly string[] = [
  "factory-gan-16",
  "factory-gan-16-max",
];
/** The cubes whose published set-ups show that a higher step is a firmer one. */
const FIRMER_UP = ["gan-16", "gan-16-max", "gan-17", "gan-v100", "pb-wr"];
/** Sold with springs too, though the list of their versions names only MagLev. */
const SPRINGS_TOO = [
  "gan-12",
  "gan-16",
  "gan-v100",
  "super-aolong",
  "super-weilong-v2",
  "tornado-v5",
];
/** Magnets that can be changed, by a published set-up or the maker's words, and not by a number of steps. */
const MAGNETS_CHANGE = [
  "gan-11-m-pro",
  "gan-12",
  "gan-v100",
  "super-aolong",
  "super-weilong-v2",
  "dayan-guhong-pro-plus",
  "dayan-tengyun-v2-m",
  "dayan-tengyun-v3-m",
  "dayan-zhanchi-pro",
  "valk-3-elite-m",
  "tornado-v2",
];

/** Whether the cube is sold both with springs and with MagLev, so that only its owner knows. */
export function asksDrive(own: OwnCube): boolean {
  const cube = cubeOf(own);
  if (!cube) return true;
  const { variants } = cube;
  return (
    variants.includes("maglev") &&
    (SPRINGS_TOO.includes(cube.id) ||
      variants.includes("magnetic") ||
      variants.includes("plain"))
  );
}

/** Springs or MagLev: as the person said, else as the cube's name says; null if neither does. */
export function ownDrive(own: OwnCube): Drive | null {
  const cube = cubeOf(own);
  if (asksDrive(own))
    return own.drive ?? (cube?.model.includes("MagLev") ? "maglev" : null);
  return cube?.variants.includes("maglev") ? "maglev" : "springs";
}

/**
 * Whether the magnets can be changed, as far as is known. Not of the PB WR: shops disagree
 * on which end of its eight steps is the strong one.
 */
export function asksMagnets(own: OwnCube): boolean {
  const cube = cubeOf(own);
  return (
    !cube ||
    (cube.adjust?.magnets !== undefined && cube.id !== "pb-wr") ||
    MAGNETS_CHANGE.includes(cube.id)
  );
}

/** A cube that is only sold as a smart one: its core holds the electronics. */
export const isSmart = (own: OwnCube): boolean =>
  cubeOf(own)?.variants[0] === "smart";

/** Sold plain and as a smart one, or not in the list: only the owner knows which it is. */
export function maybeSmart(own: OwnCube): boolean {
  const cube = cubeOf(own);
  return !cube || (!isSmart(own) && cube.variants.includes("smart"));
}

/**
 * How many steps the cube's screw and its push have, where a set-up can start from them:
 * a scale nobody has explained is not asked about. The numbers are those of MagLev.
 */
export function stepsOf(own: OwnCube): { travel?: number; force?: number } {
  const cube = cubeOf(own);
  if (!cube || ownDrive(own) === "springs") return {};
  const { travel, force } = cube.adjust ?? {};
  return {
    ...(travel && MIDDLE.includes(`factory-${cube.id}`) && { travel }),
    ...(force && FIRMER_UP.includes(cube.id) && { force }),
  };
}
