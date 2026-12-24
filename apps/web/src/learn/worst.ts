import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import type { AppView } from "../app-state";
import { loadWholeSet } from "../screens/grouped-sets";
import type { TrainSet } from "../train-state";
import { LOG } from "../trainers/log";
import { WORST, type WorstCase, worstCases } from "./plan";
import { type App, readSets, type SetKnow } from "./read";
import { ROUTE_SETS } from "./sets";

/** Everything kept of every set: what the worst cases and the set in hand are read from. */
export const readAll = (app: App, view: AppView) =>
  readSets(app, view, [...ROUTE_SETS, LOG.pll, LOG.oll]);

/** The cases of each set the person has tried. */
export const tried = async (
  read: ReadonlyMap<string, SetKnow>,
): Promise<ReadonlyMap<TrainSet, readonly TrainerCaseData[]>> =>
  new Map(
    await Promise.all(
      ROUTE_SETS.filter((set) => read.get(set)?.tries.length).map(
        async (set) => [set, await loadWholeSet(set)] as const,
      ),
    ),
  );

export async function worstNow(
  read: ReadonlyMap<string, SetKnow>,
): Promise<WorstCase[]> {
  const whole = await tried(read);
  return worstCases(
    read,
    (set) => whole.get(set)?.length ?? Number.MAX_SAFE_INTEGER,
  ).slice(0, WORST);
}
/** A case this much over the set's usual one, or missed, is weak and not only the last. */
const WEAK = 1.2;
export const anyWeak = (worst: readonly WorstCase[]) =>
  (worst[0]?.score ?? 0) >= WEAK;
/** The three the first screen names, for the set its button runs. */
export const readWorst = async (app: App, view: AppView) =>
  worstNow(await readAll(app, view));
