import { repairOrphans } from "@cubehaus/sync/local";
import type { SyncDb } from "./client";
import { localSync } from "./local-sync";
import type { NativeDb } from "./native";

/**
 * Sync over the desktop file. A sync step spans several commands in one transaction, so
 * every other use of the file waits while it runs (one gate in the page); the file itself
 * runs a batch inside that transaction without opening another (database.rs). A change
 * that adds to the outbox tells the scheduler, as the web's worker does.
 */
export function nativeSync(raw: NativeDb): { db: NativeDb; sync: SyncDb } {
  let gate: Promise<unknown> = Promise.resolve();
  function alone<T>(work: () => Promise<T>): Promise<T> {
    const run = gate.then(work);
    gate = run.catch(() => {});
    return run;
  }
  const listeners = new Set<() => void>();
  let installed = false;
  let last = 0;
  async function notify() {
    if (!installed) return;
    const [row] = await raw.all<{ n: number }>(
      "SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'sync_outbox'), 0) AS n",
    );
    const current = row?.n ?? 0;
    if (current === last) return;
    last = current;
    for (const listener of listeners) listener();
  }
  const db: NativeDb = {
    ...raw,
    all: (sql, params) => alone(() => raw.all(sql, params)),
    columns: (sql, params) => alone(() => raw.columns(sql, params)),
    batch: (statements) =>
      alone(async () => {
        await raw.batch(statements);
        await notify();
      }),
  };
  function transaction<T>(work: () => Promise<T>): Promise<T> {
    return alone(async () => {
      await raw.all("BEGIN IMMEDIATE");
      try {
        await raw.all("PRAGMA defer_foreign_keys = ON");
        const result = await work();
        try {
          await raw.all("COMMIT");
        } catch (error) {
          // A deferred foreign key keeps the transaction open: drop the orphans, then commit.
          if (!String(error).includes("FOREIGN KEY")) throw error;
          await repairOrphans(raw);
          await raw.all("COMMIT");
        }
        return result;
      } catch (error) {
        await raw.all("ROLLBACK").catch(() => {});
        throw error;
      }
    });
  }
  const steps = localSync(raw, transaction);
  const sync: SyncDb = {
    // Its steps take their turn one by one: held for all of them, the gate would never open.
    async init() {
      const info = await steps.init();
      installed = true;
      await alone(notify);
      return info;
    },
    info: () => alone(steps.info),
    attach: steps.attach,
    stage: steps.stage,
    commit: steps.commit,
    cancel: steps.cancel,
    fold: steps.fold,
    plan: () => alone(steps.plan),
    choose: steps.choose,
    originsWanted: () => alone(steps.originsWanted),
    origins: steps.origins,
    pending: steps.pending,
    refuse: steps.refuse,
    apply: steps.apply,
    prune: steps.prune,
    finish: () => alone(steps.finish),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { db, sync };
}
