import type { Cube } from "../types";
import { CUBES_3X3 } from "./cubes-3x3";
import { CUBES_OTHER } from "./cubes-other";

export const CUBES: readonly Cube[] = [...CUBES_3X3, ...CUBES_OTHER];
