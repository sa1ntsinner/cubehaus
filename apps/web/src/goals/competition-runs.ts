import type { Store } from "@cubehaus/storage";
import { roundsFinishedOn } from "../competition/run";
import { readRuns } from "../competition/store";

/**
 * How many competition rounds were finished on each of these local days, for the
 * `competition` goal: the one place Today reads them. A finished round is a result on its
 * own, whatever became of its run; a round under way is not one (competition/run.ts).
 */
export async function runsFinishedOn(
  settings: Store["settings"],
  days: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const runs = await readRuns(settings);
  return new Map(days.map((day) => [day, roundsFinishedOn(runs, day).length]));
}
