import type { Store } from "@cubehaus/storage";
import { finishedOn } from "../competition/run";
import { readRuns } from "../competition/store";

/**
 * How many competition runs (five ao5 in a row) were finished on each of these local days,
 * for the `competition` goal: the one place Today reads them. The competition mode keeps
 * its own runs (competition/store.ts); an abandoned or unfinished run is not one.
 */
export async function runsFinishedOn(
  settings: Store["settings"],
  days: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const runs = await readRuns(settings);
  return new Map(days.map((day) => [day, finishedOn(runs, day).length]));
}
