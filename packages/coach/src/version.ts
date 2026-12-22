import { BASE_STAMP } from "./base-stamp";

/** Raise it when the shape or the meaning of a record changes. */
export const ANALYSER_VERSION = 3;
/**
 * What the advice in a record came from: the algorithm data, and what the engine says of a
 * fixed set of solves. Any change to a star, a weight or a rule changes it, and a record
 * with another stamp is made again. `pnpm --filter @cubehaus/coach stamp` writes it.
 */
export { BASE_STAMP };

/** Whether a record was made by this engine from this algorithm base. */
export const isCurrent = (record: { version: number; base?: string }) =>
  record.version === ANALYSER_VERSION && record.base === BASE_STAMP;
