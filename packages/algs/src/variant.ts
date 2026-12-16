import type { Variant } from "./catalog";
import { type LibrarySet, scoreExecution } from "./execution";
export function measure(
  set: LibrarySet,
  moves: string,
  auf: number,
  source: Variant["source"],
  retired = false,
): Variant {
  const { htm, stm, qtm, regrips, seconds } = scoreExecution(moves, {
    set,
    before: auf,
    after: 0,
  });
  const generators = [
    ...new Set(moves.split(" ").map((t) => t.replace(/2?'?$/, ""))),
  ].sort();
  return {
    moves,
    auf,
    htm,
    stm,
    qtm,
    regrips,
    seconds,
    generators,
    requires: [],
    retired,
    source,
  };
}
