import type { Store } from "@cubehaus/storage";
import { parseRun, RUN_PREFIX, type Run, runKey, runText } from "./run";

/**
 * Where competition runs are kept: one synced setting a run, `competition.run.<id>`
 * (docs/data-format.md). Settings already go into the backup, "Download my data" and
 * sync, so the runs need no table of their own and no migration, and they never mix
 * with the sessions' solves.
 */
export type RunSettings = Pick<Store["settings"], "set" | "entries">;

/** Every run this version can read, oldest first. */
export async function readRuns(settings: RunSettings): Promise<Run[]> {
  const rows = await settings.entries(RUN_PREFIX);
  return rows
    .map(({ value }) => parseRun(value))
    .filter((run): run is Run => run !== null)
    .sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1));
}

export const saveRun = (settings: RunSettings, run: Run) =>
  settings.set(runKey(run.id), runText(run));

/** The run still going (solving or between rounds), the newest if there were two. */
export function liveRun(runs: readonly Run[]): Run | null {
  for (let i = runs.length - 1; i >= 0; i--) {
    const run = runs[i] as Run;
    if (run.stage === "solving" || run.stage === "pause") return run;
  }
  return null;
}
