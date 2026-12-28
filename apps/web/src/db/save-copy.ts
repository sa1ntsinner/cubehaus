import { addWaiting } from "@cubehaus/storage";
import { signedIn } from "../account/signed-in";
import { backupFileName, handOff } from "../backup-file";
import { type DbState, openDatabase } from "./open";
import { createPendingJournal } from "./pending";

/**
 * None where the browser refuses its storage: the history is saved all the same. What
 * waits for another account than the one of this history, or the one signed in, is that
 * person's, and stays out of the copy.
 */
function waitingSolves(owner?: string | null) {
  try {
    const mine = signedIn();
    return createPendingJournal(localStorage)
      .all()
      .filter(
        ({ under }) =>
          under?.account === undefined ||
          under.account === mine ||
          (owner === undefined ? mine === null : under.account === owner),
      )
      .map(({ under: _, ...solve }) => solve);
  } catch {
    return [];
  }
}

/** The history as it is stored, read past the app: a backup, or what reads of it. */
export async function saveCopy() {
  const opening = openDatabase();
  // Another tab may hold the history: this one works through it, once it has reached it,
  // and never gets the files.
  const state = await new Promise<DbState>((resolve, reject) => {
    const began = performance.now();
    const look = () => {
      const reached = opening.reached();
      if (reached) resolve(reached);
      else if (performance.now() - began > 20_000)
        reject(new Error("The history did not open"));
      else setTimeout(look, 200);
    };
    void opening.ready.then(resolve, reject);
    setTimeout(look, 0);
  });
  if (state.kind === "failed") {
    const saved = await state.recovery?.saveReadable?.();
    if (!saved) throw new Error(state.reason);
    const { data } = saved;
    const whole =
      typeof data === "string"
        ? JSON.stringify(addWaiting(JSON.parse(data), waitingSolves()))
        : data;
    const kind = typeof data === "string" ? "json" : "sqlite3";
    await handOff(backupFileName(new Date(), "recovered", kind), whole);
    return;
  }
  // What the history had no room for yet goes with it.
  const waiting =
    state.kind === "persistent"
      ? waitingSolves(
          (await state.store.owner().catch(() => undefined))?.account,
        )
      : [];
  const copy =
    state.kind === "busy" ? null : await state.exportBackup?.(waiting);
  if (!copy) throw new Error("No copy could be made");
  await handOff(backupFileName(), copy);
}
