import type { Store } from "@cubehaus/storage";
import { parseRun, RUN_PREFIX, type Run, runKey, runText } from "./run";

/**
 * Where competition runs are kept: one synced setting a run, `competition.run.<id>`
 * (docs/data-format.md). Settings already go into the backup, "Download my data" and
 * sync, so the runs need no table of their own and no migration, and they never mix
 * with the sessions' solves.
 */
export type RunSettings = Pick<Store["settings"], "set" | "entries">;

/**
 * A run on its way to the database, kept first in the browser's synchronous storage: a
 * page that goes the moment a run changes (Abandon, then a reload) does not take the
 * change with it. The database's write is asynchronous and dies with the page; the
 * journal does not, and the next read writes it again (as Learn's choices are kept,
 * db/alg-choices.ts).
 */
export type RunJournal = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;
const JOURNAL = "cubehaus.pending-run.";

function browserJournal(): RunJournal | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The runs still in the journal, by id. */
function journaled(journal: RunJournal | null): Map<string, string> {
  const found = new Map<string, string>();
  if (!journal) return found;
  try {
    for (let i = 0; i < journal.length; i++) {
      const key = journal.key(i);
      if (!key?.startsWith(JOURNAL)) continue;
      const text = journal.getItem(key);
      if (text) found.set(key.slice(JOURNAL.length), text);
    }
  } catch {
    // Then the database's copy is all there is.
  }
  return found;
}

/**
 * Every run this version can read, oldest first. A run still in the journal is newer than
 * the database's copy: it is read from there and written again.
 */
export async function readRuns(
  settings: RunSettings,
  journal: RunJournal | null = browserJournal(),
): Promise<Run[]> {
  const rows = await settings.entries(RUN_PREFIX);
  const byId = new Map<string, Run>();
  for (const { value } of rows) {
    const run = parseRun(value);
    if (run) byId.set(run.id, run);
  }
  for (const [id, text] of journaled(journal)) {
    const run = parseRun(text);
    if (!run || run.id !== id) continue;
    byId.set(id, run);
    void saveRun(settings, run, journal).catch(() => {});
  }
  return [...byId.values()].sort(
    (a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1),
  );
}

/**
 * Writes a run: into the journal at once (synchronously, before the screen changes),
 * then into the database, and out of the journal once the database has it.
 */
export function saveRun(
  settings: RunSettings,
  run: Run,
  journal: RunJournal | null = browserJournal(),
): Promise<void> {
  const text = runText(run);
  const key = JOURNAL + run.id;
  try {
    journal?.setItem(key, text);
  } catch {
    // The database alone has it then.
  }
  return settings.set(runKey(run.id), text).then(() => {
    try {
      if (journal?.getItem(key) === text) journal.removeItem(key);
    } catch {
      // Kept for the next read, which writes it again.
    }
  });
}

/** The run still going (solving or between rounds), the newest if there were two. */
export function liveRun(runs: readonly Run[]): Run | null {
  for (let i = runs.length - 1; i >= 0; i--) {
    const run = runs[i] as Run;
    if (run.stage === "solving" || run.stage === "pause") return run;
  }
  return null;
}
