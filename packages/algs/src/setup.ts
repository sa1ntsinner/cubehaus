import type { PersonalSet } from "./base";
import { inverse } from "./pair-state";
import { startOf, yFoldOf } from "./start";

/** Trainer moves start after startOf has folded leading turns into the
 * picture. Catalogue variants keep those turns and their own starting AUF.
 * The numeric pair setup is a relative U turn, never a scramble. */
export function setupOf(
  set: PersonalSet | "sb",
  alg: {
    moves: string;
    setup?: string | number;
    setupMoves?: string;
    requires?: readonly string[];
  },
) {
  if (typeof alg.setup === "string") return alg.setup;
  if (alg.requires) return alg.setupMoves ?? inverse(alg.moves);
  return inverse(startOf(alg, yFoldOf(set)).moves);
}
